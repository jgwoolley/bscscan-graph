import * as z from "zod";
import { createAddressLabel, parseAmount, parseUtcDate } from "./utils";

const utcDate = z.preprocess(
    (value) => typeof value === 'string' ? parseUtcDate(value) : value,
    z.date(),
);

export const TransactionSchema = z.object({
    "Transaction Hash": z.string().nonempty(),
    "Status": z.string().nonempty(),
    "Type": z.string().nonempty(),
    "Action": z.string().nonempty(),
    "Block": z.coerce.number(),
    "Date Time (UTC)": utcDate,
    // Exports mix checksummed and lowercase addresses for the same wallet.
    "From": z.string().trim().toLowerCase(),
    "From_NameTag": z.string().trim(),
    "To": z.string().trim().toLowerCase(),
    "To_NameTag": z.string().trim(),
    "Amount": z.string().nonempty(),
    "Value (USD)": z.string().nonempty(),
    "Asset": z.string().nonempty(),
    "Txn Fee": z.coerce.number(),
    /** The export a row came from, added by the csv-data plugin. */
    "file_name": z.string().default(''),
}).transform((tx) => ({
    ...tx,
    "From_Label": createAddressLabel(tx["From"], tx["From_NameTag"]),
    "To_Label": createAddressLabel(tx["To"], tx["To_NameTag"]),
    "Date": tx["Date Time (UTC)"].toISOString().slice(0, 10),
    "ParsedAmount": parseAmount(tx.Amount),
}));

export type Transaction = z.infer<typeof TransactionSchema>;

export type SummarizedTransaction = {
    asset: string,
    from_address: string,
    to_address: string,
    amount: number,
}

export const QueryFilterSchema = z.object({
    start: utcDate,
    end: utcDate,
    /** Empty string means all assets. */
    asset: z.string(),
    count: z.coerce.number().int().min(0),
    /** "on" from the checkbox, "true"/"false" from the URL, missing when unchecked. */
    onlyTeams: z.string().optional().transform((value) => value === 'on' || value === 'true'),
    dangleCount: z.coerce.number().int().min(0),
});

export type QueryFilter = z.infer<typeof QueryFilterSchema>;

export const UpdateQueryFilterSchema = z.object({
    date: utcDate,
    field: z.enum(["start", "end"]),
});

export type CountTransactionsResult = {
    transactionCountByDate: Map<string, number>,
    transactionCountByAddress: Map<string, number>,
    transactionCountByAsset: Map<string, number>,
}
