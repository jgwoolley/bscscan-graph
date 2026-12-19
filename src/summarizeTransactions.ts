import type { QueryFilter, SummarizedTransaction, Transaction } from "./schemas";
import { incrementMap } from "./utils";

/** Transactions of the selected asset ("" = all assets). */
export function filterByAsset(transactions: Transaction[], asset: string) {
    return asset === '' ? transactions : transactions.filter(tx => tx.Asset === asset);
}

/**
 * Filters transactions and sums the amounts sent between each pair of wallets, per asset.
 * Amounts of different assets are never added together or ranked against each other.
 */
export function summarizeTransactions({filter, transactions}: {filter: QueryFilter, transactions: Transaction[]}) {
    const start = filter.start.getTime();
    const end = filter.end.getTime();
    const filtered = filterByAsset(transactions, filter.asset).filter(tx => {
        const txTime = tx["Date Time (UTC)"].getTime();
        return txTime >= start && txTime <= end;
    });

    const amountByKey = new Map<string, number>();
    const lowerBoundKeys = new Set<string>();
    const labelByAddress = new Map<string, string>();
    const transactionCountByAddress = new Map<string, number>();
    for (const tx of filtered) {
        labelByAddress.set(tx.From, tx.From_Label);
        labelByAddress.set(tx.To, tx.To_Label);
        const key = `${tx.Asset}\t${tx.From}\t${tx.To}`;
        incrementMap(amountByKey, key, tx.ParsedAmount);
        if (tx.AmountIsLowerBound) {
            lowerBoundKeys.add(key);
        }
        incrementMap(transactionCountByAddress, tx.From, 1);
        if (tx.To !== tx.From) {
            incrementMap(transactionCountByAddress, tx.To, 1);
        }
    }

    let summarizedTransactions: SummarizedTransaction[] = [...amountByKey].map(([key, amount]) => {
        const [asset, from_address, to_address] = key.split('\t');
        return {asset, from_address, to_address, amount, lowerBound: lowerBoundKeys.has(key)};
    });
    summarizedTransactions.sort((a, b) => b.amount - a.amount);

    // The N largest edges of each asset: a raw amount only means something within its own token.
    if (filter.count !== 0) {
        const keptByAsset = new Map<string, number>();
        summarizedTransactions = summarizedTransactions.filter(tx => {
            const kept = keptByAsset.get(tx.asset) ?? 0;
            keptByAsset.set(tx.asset, kept + 1);
            return kept < filter.count;
        });
    }

    console.log(`Filtered: ${filtered.length} of ${transactions.length} transactions, ${summarizedTransactions.length} edges`);

    return {
        summarizedTransactions,
        labelByAddress,
        transactionCountByAddress,
    };
}
