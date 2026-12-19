import type { QueryFilter, SummarizedTransaction, Transaction } from "./schemas";
import { incrementMap, isTeamWallet } from "./utils";

/** Filters transactions and sums the amounts sent between each pair of wallets. */
export function summarizeTransactions({filter, transactions}: {filter: QueryFilter, transactions: Transaction[]}) {
    const start = filter.start.getTime();
    const end = filter.end.getTime();
    const filtered = transactions.filter(tx => {
        const txTime = tx["Date Time (UTC)"].getTime();
        return (filter.asset === '' || tx.Asset === filter.asset) && txTime >= start && txTime <= end;
    });
    console.log(`Filtered Transactions: Previously ${transactions.length}, now ${filtered.length}`);

    const amountByKey = new Map<string, number>();
    const labelByAddress = new Map<string, string>();
    for (const tx of filtered) {
        labelByAddress.set(tx.From, tx.From_Label);
        labelByAddress.set(tx.To, tx.To_Label);
        incrementMap(amountByKey, `${tx.Asset}\t${tx.From}\t${tx.To}`, tx.ParsedAmount);
    }

    let summarizedTransactions: SummarizedTransaction[] = [...amountByKey].map(([key, amount]) => {
        const [asset, from_address, to_address] = key.split('\t');
        return {asset, from_address, to_address, amount};
    });
    const summarizedCount = summarizedTransactions.length;

    if (filter.onlyTeams) {
        summarizedTransactions = summarizedTransactions.filter(tx => isTeamWallet(tx.from_address) || isTeamWallet(tx.to_address));
    }

    summarizedTransactions.sort((a, b) => b.amount - a.amount);
    if (filter.count !== 0) {
        summarizedTransactions = summarizedTransactions.slice(0, filter.count);
    }

    console.log(`Filtered Summarized Transactions: Previously ${summarizedCount}, now ${summarizedTransactions.length}`);

    return {
        summarizedTransactions,
        labelByAddress,
    };
}
