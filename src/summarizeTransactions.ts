import type { SummarizedTransaction, Transaction } from "./schemas";
import { determineNodeShape, incrementMap } from "./utils";


export function summarizeTransactions(date: string, transactions: Transaction[]) {        
    let transactionCount = 0;
    let transactionByAmount = new Map<string, number>();
    let labelByAddress = new Map<string, string>();

    if(date) {
        transactions = transactions.filter(row => date === row.Date);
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
    // summarizedTransactions = summarizedTransactions.sort((a, b) => a.amount - b.amount).slice(0, 50);
    summarizedTransactions = summarizedTransactions.filter( tx => {
        const from_shape = determineNodeShape(tx.from_address);
        const to_shape = determineNodeShape(tx.to_address);
        return (from_shape === 'star' || to_shape === 'star') && tx.asset === 'ZOO(ZOO)';
    });

    console.log(`Filtered Summerized Transaction: Previously ${summerizedTransactionCount}, now ${summarizedTransactions.length}`)

    return {
        summarizedTransactions,
        labelByAddress,
    }
}