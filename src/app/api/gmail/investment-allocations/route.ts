import type { NextRequest } from "next/server";
import { completeLoad } from "@/lib/data/complete-load";
import { confirmedGrowwAllocations, LINKED_ALLOCATION_REASON, VERIFIED_ALLOCATION_REASON } from "@/lib/gmail/investment-notices";
import { admin, checkOrigin, configured, failure, GmailError, json, userFor } from "@/lib/gmail/server";

export async function GET(request: NextRequest) {
  try {
    if (!configured()) return json({ allocations: [] });
    const session = json({});
    const user = await userFor(request, session);
    const db = admin();
    const [pending, settled] = await Promise.all([
      completeLoad((from, to) => db.from("gmail_messages")
        .select("message_id,transaction_id,investment_funding_ids,candidate,status,reason", { count: "exact" })
        .eq("user_id", user.id).eq("status", "review").eq("reason", VERIFIED_ALLOCATION_REASON)
        .eq("candidate->>provider", "Groww").order("created_at", { ascending: false }).order("message_id").range(from, to), row => row.message_id),
      db.from("gmail_messages").select("message_id,transaction_id,investment_funding_ids,candidate,status,reason")
        .eq("user_id", user.id).eq("status", "logged").eq("reason", LINKED_ALLOCATION_REASON)
        .order("created_at", { ascending: false }).order("message_id").limit(20),
    ]);
    if (settled.error) throw settled.error;
    const response = json({ allocations: confirmedGrowwAllocations([...pending.data, ...settled.data]) });
    for (const cookie of session.cookies.getAll()) response.cookies.set(cookie);
    return response;
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request);
    const session = json({});
    const user = await userFor(request, session);
    const body = await request.json();
    if (typeof body?.messageId !== "string" || !/^[a-f0-9]{1,80}$/.test(body.messageId)) {
      throw new GmailError("Invalid Groww confirmation.");
    }
    const base = { p_user: user.id, p_message: body.messageId };
    let params;
    if (body.action === "link" && typeof body.transactionId === "string" && body.transactionId) {
      params = { ...base, p_existing: body.transactionId };
    } else if (body.action === "record" && typeof body.accountId === "string" && typeof body.investmentId === "string"
      && typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      && Number.isSafeInteger(body.amount) && body.amount > 0
      && typeof body.reference === "string" && /^[A-Z0-9]{8,64}$/i.test(body.reference.trim())
      && body.confirmed === true) {
      params = { ...base, p_account: body.accountId, p_investment: body.investmentId,
        p_posted: body.date, p_amount: body.amount, p_reference: body.reference.trim() };
    } else {
      throw new GmailError("Choose a saved debit or enter the verified bank debit details.");
    }
    const db = admin();
    const receipt = await db.from("gmail_messages").select("investment_funding_ids").eq("user_id", user.id)
      .eq("message_id", body.messageId).maybeSingle();
    if (receipt.error) throw receipt.error;
    if (receipt.data?.investment_funding_ids?.length) throw new GmailError("The statement debits were already verified together for these orders.", 409);
    const result = await db.rpc("gmail_settle_groww_allocation", params);
    if (result.error) throw new GmailError("The bank debit could not be saved. Check the posting date and bank details.", 409);
    if (result.data?.status === "review") throw new GmailError(result.data.reason ?? "Review the bank debit.", 409);
    if (!["logged", "matched"].includes(result.data?.status)) throw new GmailError("Could not save the bank debit.", 409);
    const response = json(result.data);
    for (const cookie of session.cookies.getAll()) response.cookies.set(cookie);
    return response;
  } catch (error) { return failure(error); }
}
