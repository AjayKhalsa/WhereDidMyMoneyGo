import { parseAmountInput } from "@/lib/domain/money";
import type { ExtractedPage, Row } from "./pdf-text";
import { parseFlexibleDMYDate, parseStatementBalance, UnreadableStatementError, validateStatementBalances, type StatementRow } from "./statement-row";

const rowText = (row: Row) => row.map(item => item.text.trim()).join(" ");
const bad = (detail: string): never => { throw new UnreadableStatementError(1, [`ICICI PDF: ${detail}`]); };

/** ICICI OpTransactionHistory uses separate positioned lines for wrapped remarks. */
export function tryParseIciciPdf(pages: ExtractedPage[]): { rows: StatementRow[]; accountTail?: string } | null {
  const heading = pages.flatMap(page => page.rows).map(rowText).find(text => /statement of transactions in account no\.?/i.test(text));
  if (!heading) return null;
  const accountTail = /account no\.?\s+[\dX*]*?(\d{4})\s+in INR/i.exec(heading)?.[1];
  const rows: StatementRow[] = [];
  let lastSerial = 0;
  for (const page of pages) {
    const headerIndex = page.rows.findIndex((row, i) => /withdrawal.*deposit.*balance/i.test(rowText(row))
      && /transaction remarks/i.test(page.rows.slice(i, i + 3).map(rowText).join(" ")));
    if (headerIndex < 0) {
      if (page.rows.some(row => row.some(item => parseFlexibleDMYDate(item.text)))) bad("transaction page has no recognizable columns");
      continue;
    }
    const header = page.rows[headerIndex]!;
    const withdrawalHeader = header.find(item => /withdrawal/i.test(item.text));
    const depositHeader = header.find(item => /deposit/i.test(item.text));
    const balanceHeader = header.find(item => /balance/i.test(item.text));
    const remarks = page.rows.slice(headerIndex, headerIndex + 3).flat()
      .find(item => /transaction remarks/i.test(item.text));
    if (!withdrawalHeader || !depositHeader || !balanceHeader || !remarks) return bad("missing amount or remark column");
    const remarkLeft = page.rows.slice(headerIndex, headerIndex + 3).flat()
      .find(item => /cheque number/i.test(item.text))?.xEnd ?? remarks.x - 55;
    const debitRight = (withdrawalHeader.xEnd + depositHeader.xEnd) / 2;
    const creditRight = (depositHeader.xEnd + balanceHeader.xEnd) / 2;
    const body = page.rows.slice(headerIndex + 1);
    const end = body.findIndex(row => /^(?:sincer[e]?ly|team icici|this is a system generated|legends? for|www\.icici)/i.test(rowText(row)));
    const table = end < 0 ? body : body.slice(0, end);
    const anchors = table.flatMap((row, index) => {
      const serialText = row.find(item => item.x < withdrawalHeader.x && /^\d+$/.test(item.text.trim()));
      const day = row.find(item => item.x < remarkLeft && /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(item.text.trim()));
      if (!day) return [];
      const date = parseFlexibleDMYDate(day.text);
      if (!date || !serialText || serialText.x >= day.x) return bad("invalid transaction date or number");
      return [{ row, index, date, day, serial: Number(serialText.text) }];
    });
    for (const [index, anchor] of anchors.entries()) {
      if (anchor.serial !== ++lastSerial) bad("transaction sequence has a gap");
      const amounts = anchor.row.filter(item => item.xEnd >= withdrawalHeader.x && /^[\d,.−-]+$/.test(item.text.trim()));
      const debit = amounts.find(item => item.xEnd < debitRight);
      const credit = amounts.find(item => item.xEnd >= debitRight && item.xEnd < creditRight);
      const closing = amounts.find(item => item.xEnd >= creditRight);
      const withdrawal = debit ? parseAmountInput(debit.text) : 0;
      const deposit = credit ? parseAmountInput(credit.text) : 0;
      const balance = closing ? parseStatementBalance(closing.text.replace("−", "-")) : null;
      if (withdrawal === null || deposit === null || balance === null || amounts.length !== 2 || (withdrawal > 0) === (deposit > 0)) {
        return bad(`amounts could not be verified at entry ${anchor.serial}`);
      }
      // Remarks headlines can start 5 PDF units above the date. The next
      // headline belongs with its own date even when references wrap.
      const next = anchors[index + 1];
      const first = Math.max(0, anchor.index - 1);
      const narration = table.slice(first, next?.index ?? table.length)
        .filter(line => line[0]!.y <= anchor.day.y + 7 && (!next || line[0]!.y > next.day.y + 7))
        .flatMap(line => line.filter(item => item.x > remarkLeft && item.xEnd < withdrawalHeader.x))
        .map(item => item.text.trim()).filter(Boolean).join(" ");
      if (!narration) bad(`no bank narration at entry ${anchor.serial}`);
      rows.push({ date: anchor.date, narration, withdrawal, deposit, balance });
    }
  }
  return { rows: rows.length ? validateStatementBalances(rows, "ICICI PDF") : bad("no transaction rows found"), accountTail };
}
