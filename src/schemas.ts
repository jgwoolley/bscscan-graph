import * as z from "zod";

export function createTransactionLabel(address:string, nametag:string) {
    if(!nametag || nametag === "") {
        return `${address.substring(0, 6)}...${address.substring(address.length - 4, address.length)}`;
    }

    return nametag;
}

function createParsedAmount(rawAmount: string) {
    
    rawAmount = rawAmount.replace(',', '');

    if(rawAmount.endsWith('T')) {
        return parseFloat(rawAmount) * 1_000_000_000_000;
    }

    if(rawAmount.endsWith('B')) {
        return parseFloat(rawAmount) * 1_000_000_000;
    }

    if(rawAmount.endsWith('M')) {
        return parseFloat(rawAmount) * 1_000_000;
    }

    return parseFloat(rawAmount);
}

export const TransactionSchema = z.object({
    "Transaction Hash": z.string().nonempty(),
    "Status": z.string().nonempty(),
    "Type": z.string().nonempty(),
    "Action": z.string().nonempty(),
    "Block": z.coerce.number(),
    "Date Time (UTC)": z.coerce.date(),
    "From": z.string(),
    "From_NameTag": z.string(),
    "To": z.string(),
    "To_NameTag": z.string(),
    "Amount": z.string().nonempty(),
    "Value (USD)": z.string().nonempty(),
    "Asset": z.string().nonempty(),
    "Txn Fee": z.coerce.number(),
}).transform((tx) => ({
    ...tx,
    "From_Label": createTransactionLabel(tx["From_NameTag"], tx["From_NameTag"]),
    "To_Label": createTransactionLabel(tx["To"], tx["To_NameTag"]),
    "Date": tx["Date Time (UTC)"].toLocaleDateString('en-CA'),
    "ParsedAmount": createParsedAmount(tx.Amount),
}));

export const TransactionsSchema = z.array(TransactionSchema);

export type Transaction = z.infer<typeof TransactionSchema>;
export type Transactions = z.infer<typeof TransactionsSchema>;

export type SummarizedTransaction = {
    asset: string,
    from_address: string,
    to_address: string,
    amount: number,
}