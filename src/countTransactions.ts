import type { CountTransactionsResult, Transactions } from "./schemas";
import { incrementMap } from "./utils";

export function countTransactions({transactions}: {transactions: Transactions}): CountTransactionsResult {
    let transactionCountByDate = new Map<string, number>();
    let transactionCountByAddress = new Map<string, number>();
    let transactionCountByAsset = new Map<string, number>();

    for(const tx of transactions) {
        incrementMap(transactionCountByDate, tx.Date, 1);
        incrementMap(transactionCountByAddress, tx.To, 1);
        incrementMap(transactionCountByAsset, tx.Asset, 1);
    }

    return {
        transactionCountByDate: new Map([...transactionCountByDate.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
        transactionCountByAddress: new Map([...transactionCountByAddress.entries()].sort((a, b) => b[1] - a[1])),
        transactionCountByAsset: new Map([...transactionCountByAsset.entries()].sort((a, b) => b[1] - a[1])),
    };


}