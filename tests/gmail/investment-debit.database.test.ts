import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { isInvestmentDebit, isMutualFundDebit, parseAlert } from "@/lib/gmail/alerts";
import { classifiedAlert } from "@/lib/gmail/classification";
import { reviewDefaults } from "@/lib/gmail/review-defaults";
import { parseExpenseInput } from "@/lib/engine/parser";
import { buildImportDrafts } from "@/lib/import/build-drafts";

const user = "11111111-1111-4111-8111-111111111111";
const day = "2026-10-21";
const narration = "MUTUAL FUNDS ICCL";

test("the HDFC mutual fund UPI format defaults to Invested even when a category rule exists", () => {
  const alert = parseAlert("alerts@hdfcbank.bank.in", "You have done a UPI txn. Check details!",
    "Dear Customer, Greetings from HDFC Bank! Rs.40000.00 is debited from your account ending 7900 towards VPA example.brk@validhdfc (MUTUAL FUNDS ICCL) on 21-10-26. UPI transaction reference no.: 123456789012");
  assert.ok(alert);
  assert.equal(alert.amount, 4_000_000);
  assert.equal(alert.reference, "123456789012");
  assert.equal(isMutualFundDebit(alert), true);
  assert.equal(reviewDefaults(alert).kind, "INVESTMENT");
  assert.equal(classifiedAlert(alert, [], [{id: "other"}]).categoryId, undefined);
  assert.equal(isInvestmentDebit({...alert, merchant: "Groww"}), true);
  assert.equal(isMutualFundDebit({...alert, merchant: "Groww"}), false);
  assert.equal(isInvestmentDebit({...alert, direction: "credit"}), false);
  assert.equal(parseExpenseInput("Rs.40000.00 is debited from your account ending 7900 towards VPA example.brk@validhdfc (MUTUAL FUNDS ICCL) on 21-10-26. UPI transaction reference no.: 123456789012").type, "INVESTMENT");
  assert.equal(buildImportDrafts([{
    date: day, withdrawal: 4_000_000, deposit: 0,
    narration: "UPI-MUTUAL FUNDS ICCL-example.brk@validhdfc-123456789012",
  }], "bank", [], [])[0]!.type, "INVESTMENT");
});

test("verified mutual fund debits post once, preserve distinct references and leave ambiguous entries in review", async () => {
  const db = await PGlite.create();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as 'select null::uuid';");
    const dir = new URL("../../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(f => f.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    await db.query("insert into auth.users values ($1)", [user]);
    await db.query("insert into accounts(id,user_id,name,type,opening_balance) values ('bank',$1,'HDFC','BANK',0)", [user]);
    await db.query("insert into investments(id,user_id,name,kind) values ('fund',$1,'Mutual Funds','MUTUAL_FUND')", [user]);
    await db.query("insert into gmail_connections(user_id,email,refresh_token,start_date) values ($1,'person@example.com','test','2026-10-01')", [user]);
    const receipt = async (id: string, ref: string | null, overrides: object = {}, version = 0) => {
      const alert = {direction:"debit",instrument:"bank",merchant:narration,amount:4_000_000,date:day,accountId:"bank",reference:ref,timeSource:"gmail",occurredAt:day+"T13:33:50",...overrides};
      await db.query("insert into gmail_messages(user_id,message_id,status,candidate,parser_version) values ($1,$2,'review',$3,$4)", [user,id,JSON.stringify(alert),version]);
    };
    const automatic = async (id: string) => (await db.query<{result:string}>("select gmail_commit_investment($1,$2,'bank',p_automatic=>true) as result", [user,id])).rows[0]!.result;
    const manual = async (id: string, fund = "fund") => (await db.query<{result:string}>("select gmail_commit_investment($1,$2,'bank',$3) as result", [user,id,fund])).rows[0]!.result;

    await receipt("one","123456789001");
    await receipt("copy","123456789001");
    await receipt("two","123456789002");
    assert.equal(await automatic("one"), "logged");
    assert.equal(await automatic("one"), "logged");
    assert.equal(await automatic("copy"), "matched");
    assert.equal(await automatic("two"), "logged");
    const rows = (await db.query("select type, amount::int, date::date::text as posting_day, date::time::text clock, investment_id, category_id from transactions order by id")).rows;
    assert.deepEqual(rows, Array(2).fill({type:"INVESTMENT",amount:4_000_000,posting_day:day,clock:"00:00:00",investment_id:"fund",category_id:null}));

    await db.query("insert into transactions(id,user_id,type,amount,description,date,account_id,source,notes) values ('expense',$1,'EXPENSE',5000,'Other',$2,'bank','manual','reference 123456789003')", [user,day]);
    await receipt("mistyped","123456789003",{amount:5000});
    assert.equal(await automatic("mistyped"), "review");
    assert.equal(await manual("mistyped"), "review");
    assert.equal((await db.query<{n:number}>("select count(*)::int n from transaction_sources where transaction_id='expense'")).rows[0]!.n, 0);
    assert.equal((await db.query<{type:string}>("select type from transactions where id='expense'")).rows[0]!.type, "EXPENSE");

    await receipt("unreferenced",null,{amount:6000});
    await receipt("platform","123456789004",{merchant:"Groww",amount:6500});
    await receipt("older","123456789005",{amount:7000},9);
    assert.equal(await automatic("unreferenced"), "review");
    assert.equal(await automatic("platform"), "review");
    assert.equal(await automatic("older"), "review");
    assert.equal(await manual("older","unknown-fund"), "review");

    await db.query("insert into investments(id,user_id,name,kind) values ('other-fund',$1,'Second holding','MUTUAL_FUND')", [user]);
    await receipt("ambiguous","123456789006",{amount:8000,timeSource:"bank",timeConfidence:"exact"});
    assert.equal(await automatic("ambiguous"), "review");
    assert.equal(await manual("ambiguous","other-fund"), "logged");
    assert.equal((await db.query<{investment_id:string}>("select investment_id from transactions where amount=8000")).rows[0]!.investment_id, "other-fund");
    assert.equal((await db.query<{clock:string}>("select date::time::text clock from transactions where amount=8000")).rows[0]!.clock, "13:33:50");

    await db.exec("set role authenticated");
    await assert.rejects(db.query("select gmail_commit_investment($1,'older','bank','fund')", [user]), /permission denied/);
  } finally {
    await db.close();
  }
});
