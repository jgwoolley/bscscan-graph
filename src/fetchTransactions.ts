import * as z from "zod";
import { TransactionSchema, type Transaction } from "./schemas";

/** Advanced filter exports round amounts ("372.25 M"); token exports have every digit. */
function isExactAmount(tx: Transaction) {
    return /\d$/.test(tx.Amount);
}

/**
 * The same transfer can appear in several exports, and not always with identical rows
 * (amount precision, fee and value columns differ between export types). Exports have
 * no log index, so one transaction can also hold several transfers that look alike.
 *
 * Rows are grouped by transfer (hash, from, to, asset). For each group, the rows of the
 * single export that lists it most often are kept, preferring exports with exact amounts.
 * Copies across exports collapse to one, while distinct transfers within an export survive.
 */
export function deduplicateTransactions(transactions: Transaction[]) {
    const rowsByFileByTransfer = new Map<string, Map<string, Transaction[]>>();
    for (const tx of transactions) {
        const transfer = [tx["Transaction Hash"].toLowerCase(), tx.From, tx.To, tx.Asset].join('\t');
        let rowsByFile = rowsByFileByTransfer.get(transfer);
        if (!rowsByFile) {
            rowsByFile = new Map();
            rowsByFileByTransfer.set(transfer, rowsByFile);
        }
        const rows = rowsByFile.get(tx.file_name);
        if (rows) {
            rows.push(tx);
        } else {
            rowsByFile.set(tx.file_name, [tx]);
        }
    }

    const exactCount = (rows: Transaction[]) => rows.filter(isExactAmount).length;
    const deduplicated: Transaction[] = [];
    for (const rowsByFile of rowsByFileByTransfer.values()) {
        let best: Transaction[] = [];
        for (const rows of rowsByFile.values()) {
            if (rows.length > best.length || (rows.length === best.length && exactCount(rows) > exactCount(best))) {
                best = rows;
            }
        }
        deduplicated.push(...best);
    }
    return deduplicated;
}

/**
 * Rows bundled at build time from data/ (see the csv-data plugin in vite.config.ts). A build without
 * data/, such as the GitHub Pages one, bundles an empty list and the page relies on uploads instead.
 */
export async function fetchBundledRows(): Promise<Record<string, string>[]> {
    const dataUrl = 'data.json';
    try {
        const response = await fetch(dataUrl);
        if (!response.ok) {
            console.info(`No bundled data (${dataUrl}: HTTP ${response.status})`);
            return [];
        }
        const rows = z.array(z.record(z.string(), z.string())).safeParse(await response.json());
        if (rows.error) {
            console.error(`Ignoring ${dataUrl}:`, z.prettifyError(rows.error));
            return [];
        }
        return rows.data;
    } catch (error) {
        console.error(`Failed to fetch ${dataUrl}`, error);
        return [];
    }
}

/** Validated, de-duplicated transactions. Bad rows are skipped rather than throwing away every export because of one. */
export function toTransactions(rows: unknown[]): Transaction[] {
    const parsed: Transaction[] = [];
    for (const row of rows) {
        const result = TransactionSchema.safeParse(row);
        if (!result.success) {
            console.warn('Skipped invalid row', z.prettifyError(result.error), row);
        } else if (result.data.To === '' || result.data.From === '') {
            console.warn('Skipped row with empty To/From', result.data);
        } else {
            parsed.push(result.data);
        }
    }

    const transactions = deduplicateTransactions(parsed);
    console.log(`Transactions: ${rows.length} rows, ${parsed.length} valid with To/From, ${transactions.length} after removing duplicates`);
    return transactions;
}
