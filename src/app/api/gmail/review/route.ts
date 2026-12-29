import type { NextRequest } from "next/server";
import { admin, checkOrigin, failure, GmailError, json, userFor } from "@/lib/gmail/server";
import { correctedRule } from "@/lib/gmail/classification";
import { learningData, ruleRow } from "@/lib/gmail/learning-data";
import { isInvestmentNotice } from "@/lib/gmail/investment-notices";
import { isInvestmentDebit, type Alert } from "@/lib/gmail/alerts";

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request); const user = await userFor(request); const db = admin();
    const body = await request.json();
    if (typeof body.messageId !== "string" || !/^[a-f0-9]+$/.test(body.messageId)) throw new GmailError("Invalid message.");
    if (body.action === "ignore") {
      const kept = await db.from("gmail_messages").update({category_review:false,category_review_snapshot:null,reason:null}).eq("user_id",user.id).eq("message_id",body.messageId).eq("status","logged").eq("category_review",true);
      if(kept.error)throw kept.error;
      const result = await db.from("gmail_messages").update({ status: "ignored", reason: "Dismissed by you." }).eq("user_id", user.id).eq("message_id", body.messageId).eq("status", "review");
      if (result.error) throw result.error;
      return json({ status: "ignored" });
    }
    const candidateCheck = await db.from('gmail_messages').select('candidate,category_review,reason').eq('user_id', user.id).eq('message_id', body.messageId).maybeSingle();
    if (candidateCheck.error) throw candidateCheck.error;
    if (isInvestmentNotice(candidateCheck.data?.candidate)) throw new GmailError("This confirms investment units, not a bank debit. Verify the cash payment before recording or linking it.");
    const receipt = candidateCheck.data;
    if (receipt?.candidate && isInvestmentDebit(receipt.candidate as Alert)) {
      const match = body.action === "match" && typeof body.existingTransactionId === "string";
      const log = body.action === "log" && body.type === "INVESTMENT" && typeof body.investmentId === "string";
      if (typeof body.accountId !== "string" || (!match && !log) || receipt.category_review) {
        throw new GmailError("Choose a bank account and investment holding, or link an existing investment.");
      }
      const result = await db.rpc("gmail_commit_investment", {
        p_user: user.id, p_message: body.messageId, p_account: body.accountId,
        p_investment: log ? body.investmentId : null, p_existing: match ? body.existingTransactionId : null,
        p_separate: log && body.allowDuplicate === true,
      });
      if (result.error) throw new GmailError("Could not save this investment. Refresh and try again.", 409);
      if (result.data === "review") {
        const updated = await db.from("gmail_messages").select("reason").eq("user_id", user.id).eq("message_id", body.messageId).maybeSingle();
        throw new GmailError(updated.data?.reason !== receipt.reason && updated.data?.reason
          ? updated.data.reason : "Check the bank account, holding and any matching ledger entry before saving.", 409);
      }
      return json({ status: result.data });
    }
    if (body.action === "match" && typeof body.existingTransactionId === "string" && typeof body.accountId === "string") {
      const result = await db.rpc("gmail_match_existing", { p_user: user.id, p_message: body.messageId,
        p_account: body.accountId, p_transaction: body.existingTransactionId });
      if (result.error || result.data === "review") throw new GmailError("The chosen entry does not match this alert. Check the account, direction, date and amount.", 409);
      return json({ status: result.data });
    }
    if (body.action !== "log" || !["EXPENSE", "INCOME", "TRANSFER"].includes(body.type) || typeof body.accountId !== "string") throw new GmailError("Choose the transaction type and account.");
    if(receipt?.candidate?.refundStatus==='initiated'&&!receipt.category_review&&body.refundPosted!==true)throw new GmailError('Confirm that this initiated refund is posted to your card before recording it.');
    let ruleChange=null;
    if(body.learnCategory===true&&body.type==='EXPENSE'&&body.isRefund!==true&&typeof body.categoryId==='string'){
      const mail=await db.from('gmail_messages').select('candidate').eq('user_id',user.id).eq('message_id',body.messageId).maybeSingle();if(mail.error)throw mail.error;
      if(mail.data?.candidate){const data=await learningData(db,user.id);const change=correctedRule(mail.data.candidate as Alert,body.categoryId,data.rules);
        if(change)ruleChange={before:change.before?ruleRow(change.before):null,after:ruleRow({...change.after,id:change.before?.id??`${user.id}_${change.after.id}`})};}
    }
    const result = await db.rpc("gmail_review_save", {
      p_user: user.id, p_message: body.messageId, p_type: body.type, p_account: body.accountId,
      p_destination: typeof body.toAccountId === "string" && body.toAccountId || null,
      p_category: typeof body.categoryId === "string" && body.categoryId || null,
      p_refund: body.isRefund === true, p_allow_duplicate: body.allowDuplicate === true,p_rule:ruleChange,
    });
    if (result.error) throw new GmailError(receipt?.category_review
      ? "The saved entry or rule changed. Reload or edit the current ledger entry."
      : "Could not add the payment. Check the account, transaction type and category.", 409);
    if (result.data === "review") {
      const updated = await db.from("gmail_messages").select("reason").eq("user_id", user.id).eq("message_id", body.messageId).maybeSingle();
      throw new GmailError(updated.data?.reason !== receipt?.reason && updated.data?.reason
        ? updated.data.reason : "Check for a saved payment before adding a separate entry.", 409);
    }
    return json({ status: result.data });
  } catch (e) { return failure(e); }
}
