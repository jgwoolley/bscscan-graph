import type { QueryFilter, SummarizedTransaction, Transaction } from "./schemas";
import { determineNodeShape, incrementMap } from "./utils";


export function summarizeTransactions({filter, transactions}: {filter: QueryFilter, transactions: Transaction[]}) {        
    let transactionCount = 0;
    let transactionByAmount = new Map<string, number>();
    let labelByAddress = new Map<string, string>();

    if(filter.asset !== '-- SELECT --') {
        transactions = transactions.filter(tx => {
            return tx.Asset === filter.asset;
        });
    }

    if(filter.start && filter.end) {
        transactions = transactions.filter(row => {
            const txTime = row["Date Time (UTC)"].getTime();
            return txTime > filter.start.getTime() && txTime <= filter.end.getTime();
        });
    }

    transactions.forEach((row) => {
        const key = `${row.Asset}\t${row.From}\t${row.To}`;
        labelByAddress.set(row.From, row.From_Label);
        labelByAddress.set(row.To, row.To_Label);

        incrementMap(transactionByAmount, key, row.ParsedAmount);
        transactionCount++;
    });

    console.log(`Filtered Transactions: Previously ${transactions.length}, now ${transactionCount}`);

    let summarizedTransactions: SummarizedTransaction[] = [];

    transactionByAmount.forEach((amount, key) => {
        const split = key.split('\t');
        summarizedTransactions.push({
            asset: split[0],
            from_address: split[1],
            to_address: split[2],
            amount,
        });
    });

    const summerizedTransactionCount = summarizedTransactions.length;

    summarizedTransactions = summarizedTransactions.sort((a, b) => b.amount - a.amount);

    if(filter.count !== 0) {
        summarizedTransactions = summarizedTransactions.slice(0, filter.count);
    }

    if(filter.onlyTeams) {
        summarizedTransactions = summarizedTransactions.filter( tx => {
            const from_shape = determineNodeShape(tx.from_address);
            const to_shape = determineNodeShape(tx.to_address);
            return (from_shape === 'star' || to_shape === 'star') && tx.asset === 'ZOO(ZOO)';
        });
    }

    console.log(`Filtered Summerized Transaction: Previously ${summerizedTransactionCount}, now ${summarizedTransactions.length}`)

    return {
        summarizedTransactions,
        labelByAddress,
    }
}