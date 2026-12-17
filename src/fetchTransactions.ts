import * as z from "zod";
import { TransactionSchema, TransactionsSchema, type Transaction } from "./schemas";

export async function fetchTransactions() {
    const dataUrl = 'data.json';
    const response = await fetch(dataUrl);
    if(!response.ok) {
        console.error(`Failed to fetch: ${dataUrl}`);
        return;
    }
    const data = await response.json();
    const rawTransactionsResult = await TransactionsSchema.safeParseAsync(data);

    if(rawTransactionsResult.error) {
        console.error(z.prettifyError(rawTransactionsResult.error));
        return;
    }

    const rawTransactions = rawTransactionsResult.data;
    const deduplicatedTransactions = new Set<string>();

    const beforeCount = rawTransactions.length;
    rawTransactions.forEach(transaction => {
        const transactionJson = JSON.stringify(transaction);
        deduplicatedTransactions.add(transactionJson);
    });

    const transactions: Transaction[] = [];
    for(const transactionJson of deduplicatedTransactions) {
        const data: unknown = JSON.parse(transactionJson);
        const tx = TransactionSchema.parse(data);
        if(tx.To.trim() === '' || tx.From.trim() === '') {
            console.warn('Skipped row with empty To/From', tx)
            continue;
        }
        transactions.push(tx);
    }

    console.log(`Deduplicated Transactions: Previously ${beforeCount}, now ${transactions.length}`)

    return transactions;
}