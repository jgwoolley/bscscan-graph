import * as z from "zod";
import { TransactionsSchema, type Transaction } from "./schemas";

export async function fetchTransactions(): Promise<Transaction[] | undefined> {
    const dataUrl = 'data.json';
    const response = await fetch(dataUrl);
    if (!response.ok) {
        console.error(`Failed to fetch: ${dataUrl}`);
        return;
    }
    const result = TransactionsSchema.safeParse(await response.json());
    if (result.error) {
        console.error(z.prettifyError(result.error));
        return;
    }

    // The same transfer can appear in several exports.
    const seen = new Set<string>();
    const transactions: Transaction[] = [];
    for (const tx of result.data) {
        if (tx.To === '' || tx.From === '') {
            console.warn('Skipped row with empty To/From', tx);
            continue;
        }
        const key = JSON.stringify(tx);
        if (!seen.has(key)) {
            seen.add(key);
            transactions.push(tx);
        }
    }

    console.log(`Deduplicated Transactions: Previously ${result.data.length}, now ${transactions.length}`);
    return transactions;
}
