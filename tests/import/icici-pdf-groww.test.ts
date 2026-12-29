import assert from "node:assert/strict";
import test from "node:test";
import { buildImportDrafts } from "@/lib/import/build-drafts";
import { tryParseIciciPdf } from "@/lib/import/icici-pdf-parser";
import type { Row } from "@/lib/import/pdf-text";

const row = (y: number, ...fields: [string, number, number][]): Row =>
  fields.map(([text, x, xEnd]) => ({ text, x, xEnd, y }));
const pages = [{ pageNumber: 1, rows: [
  row(740, ["Statement of Transactions in Account no. 111111005159 in INR for the period", 62, 500]),
  row(619, ["Transaction", 60, 108], ["Withdrawal", 399, 447], ["Deposit", 474, 504], ["Balance", 532, 564]),
  row(614, ["Cheque Number", 122, 186], ["Transaction Remarks", 247, 332]),
  row(604, ["Date", 65, 98]),
  row(539, ["1", 30, 35], ["21.12.2026", 61, 104], ["30000.00", 484, 520], ["33556.07", 535, 571]),
  row(534, ["UPI/Example payer/statement remark", 192, 380]),
  row(474, ["NACH trxn", 192, 235]),
  row(469, ["2", 30, 35], ["26.12.2026", 61, 104], ["10000.00", 418, 453], ["23556.07", 535, 571]),
  row(464, ["ACH/Groww Pay Services", 192, 288]),
  row(454, ["P/ICIC7021300000000000/00001EXAMPLEABC01", 192, 383]),
  row(444, ["V111111110001", 192, 255]),
  row(434, ["NACH trxn", 192, 235]),
  row(429, ["3", 30, 35], ["26.12.2026", 61, 104], ["10000.00", 418, 453], ["13556.07", 535, 571]),
  row(424, ["ACH/Groww Pay Services", 192, 288]),
  row(414, ["P/ICIC7021300000000000/00002EXAMPLEABC02", 192, 383]),
  row(404, ["G111111110002", 192, 255]),
  row(300, ["Team ICICI Bank", 30, 150]),
] }];

test("the ICICI PDF importer preserves distinct references for equal Groww NACH debits", () => {
  const parsed = tryParseIciciPdf(pages)!;
  assert.equal(parsed.accountTail, "5159");
  assert.equal(parsed.rows.length, 3);
  const drafts = buildImportDrafts(parsed.rows, "icici", [], []);
  assert.deepEqual(drafts.map(draft => [draft.type, draft.amount, draft.reference]), [
    ["INCOME", 3000000, undefined],
    ["INVESTMENT", 1000000, "00001EXAMPLEABC01V111111110001"],
    ["INVESTMENT", 1000000, "00002EXAMPLEABC02G111111110002"],
  ]);
  assert.deepEqual(drafts.slice(1).map(draft => draft.categoryId), [undefined, undefined]);
});

test("a missing ICICI statement row cannot be imported as a partial statement", () => {
  const broken = pages.map(page => ({ ...page, rows: page.rows.filter(line => line[0]?.y !== 469) }));
  assert.throws(() => tryParseIciciPdf(broken), /Couldn't read this statement confidently/);
});
