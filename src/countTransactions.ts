import type { CountTransactionsResult, Transaction } from "./schemas";
import { incrementMap } from "./utils";

export function countTransactions(transactions: Transaction[]): CountTransactionsResult {
    const transactionCountByDate = new Map<string, number>();
    const transactionCountByAddress = new Map<string, number>();
    const transactionCountByAsset = new Map<string, number>();

    for (const tx of transactions) {
        incrementMap(transactionCountByDate, tx.Date, 1);
        incrementMap(transactionCountByAddress, tx.From, 1);
        if (tx.To !== tx.From) {
            incrementMap(transactionCountByAddress, tx.To, 1);
        }
        incrementMap(transactionCountByAsset, tx.Asset, 1);
    }

    return {
        transactionCountByDate: new Map([...transactionCountByDate].sort((a, b) => a[0].localeCompare(b[0]))),
        transactionCountByAddress: new Map([...transactionCountByAddress].sort((a, b) => b[1] - a[1])),
        transactionCountByAsset: new Map([...transactionCountByAsset].sort((a, b) => b[1] - a[1])),
    };
}
