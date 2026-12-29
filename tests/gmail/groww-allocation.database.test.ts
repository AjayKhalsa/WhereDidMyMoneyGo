import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { confirmedGrowwAllocations, VERIFIED_ALLOCATION_REASON } from "@/lib/gmail/investment-notices";

const user = "11111111-1111-4111-8111-111111111111";
const otherUser = "22222222-2222-4222-8222-222222222222";
const date = "2026-10-21";
const candidate = (orderId: string) => ({
  kind: "investment-allocation", provider: "Groww", scheme: "Example Midcap Fund",
  netAmount: 999950, units: "82.841", orderId,
});

test("confirmed same-value Groww orders stay distinct and an unauthenticated copy is excluded", () => {
  const receipt = (message_id: string, orderId: string, reason = VERIFIED_ALLOCATION_REASON) => ({
    message_id, status: "review", transaction_id: null, reason, candidate: candidate(orderId),
  });
  const rows = confirmedGrowwAllocations([
    receipt("a", "GME00000001"), receipt("b", "GME00000002"),
    receipt("c", "GME00000001"), receipt("d", "GME00000003", "Sender authentication could not be verified."),
  ]);
  assert.deepEqual(rows.map(row => row.message_id), ["a", "b"]);
  assert.equal(rows[0]?.candidate.netAmount, 999950);
});

test("Groww allocation uses verified bank cash once and a combined debit can cover distinct orders", async () => {
  const db = await PGlite.create();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as 'select null::uuid';");
    const dir = new URL("../../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(f => f.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    await db.query("insert into auth.users values ($1),($2)", [user, otherUser]);
    await db.query("insert into accounts(id,user_id,name,type,opening_balance) values ('bank',$1,'ICICI','BANK',0)", [user]);
    await db.query("insert into investments(id,user_id,name,kind) values ('fund',$1,'Mutual Funds','MUTUAL_FUND')", [user]);
    const receipt = async (id: string, order: string, reason = VERIFIED_ALLOCATION_REASON) =>
      db.query("insert into gmail_messages(user_id,message_id,status,candidate,reason) values ($1,$2,'review',$3,$4)", [user,id,JSON.stringify(candidate(order)),reason]);
    const record = async (id: string, ref: string, amount = 1000000) => (await db.query<{result:{status:string;transactionId?:string}}>(
      "select gmail_settle_groww_allocation($1,$2,p_account=>'bank',p_posted=>$3,p_amount=>$4,p_reference=>$5,p_investment=>'fund') as result",
      [user,id,date,amount,ref])).rows[0]!.result;
    const link = async (id: string, tx: string, owner = user) => (await db.query<{status:string}>(
      "select gmail_settle_groww_allocation($1,$2,$3)->>'status' as status", [owner,id,tx])).rows[0]!.status;
    const count = async () => (await db.query<{count:number}>("select count(*)::int from transactions")).rows[0]!.count;

    await receipt("one", "GME00000001");
    await receipt("copy", "GME00000001");
    await receipt("two", "GME00000002");
    await receipt("forged", "GME00000003", "Sender authentication could not be verified.");
    assert.equal(await count(), 0);
    assert.equal((await record("forged", "123456789033")).status, "review");
    assert.equal((await record("one", "GME00000001")).status, "review");
    assert.equal((await record("one", "123456789011", 999000)).status, "review");
    const first = await record("one", "123456789011");
    assert.equal(first.status, "logged");
    assert.equal((await record("copy", "123456789011")).transactionId, first.transactionId);
    assert.equal(await link("two", first.transactionId!), "review");
    assert.equal((await record("two", "123456789011")).status, "review");
    assert.equal(await link("two", first.transactionId!, otherUser), "review");
    assert.equal((await record("two", "123456789012")).status, "logged");
    assert.deepEqual((await db.query("select type, amount::int, date::date::text as bank_day, account_id from transactions order by id")).rows,
      Array(2).fill({type:"INVESTMENT",amount:1000000,bank_day:date,account_id:"bank"}));

    await receipt("three", "GME00000003");
    await receipt("four", "GME00000004");
    await receipt("five", "GME00000005");
    await db.query("insert into transactions(id,user_id,type,amount,description,date,account_id,source) values ('combined',$1,'INVESTMENT',2000000,'Groww',$2,'bank','manual'),('expense',$1,'EXPENSE',1000000,'Groww',$2,'bank','manual')", [user,date]);
    assert.equal(await link("three", "expense"), "review");
    assert.equal(await link("three", "combined"), "matched");
    assert.equal(await link("four", "combined"), "matched");
    assert.equal(await link("five", "combined"), "review");
    assert.equal(await count(), 4);

    await db.exec("set role authenticated");
    await assert.rejects(db.query("select gmail_settle_groww_allocation($1,'five','combined')", [user]), /permission denied/);
  } finally {
    await db.close();
  }
});
