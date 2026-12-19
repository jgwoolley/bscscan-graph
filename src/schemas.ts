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
    // Amounts above BscScan's display cap are exported as "> 999 T".
    "Amount": z.string().nonempty().refine((amount) => Number.isFinite(parseAmount(amount)), "Amount is not a number"),
    "Value (USD)": z.string().nonempty(),
    "Asset": z.string().nonempty(),
    "Txn Fee": z.coerce.number(),
    /** Token contract, when the csv-data plugin could link the asset to a token page export. */
    "Contract": z.string().default(''),
    /** The export a row came from, added by the csv-data plugin. */
    "file_name": z.string().default(''),
}).transform((tx) => ({
    ...tx,
    "From_Label": createAddressLabel(tx["From"], tx["From_NameTag"]),
    "To_Label": createAddressLabel(tx["To"], tx["To_NameTag"]),
    "Date": tx["Date Time (UTC)"].toISOString().slice(0, 10),
    "ParsedAmount": parseAmount(tx.Amount),
    /** The real amount is larger: BscScan only showed "> 999 T". */
    "AmountIsLowerBound": tx.Amount.startsWith('>'),
}));

export type Transaction = z.infer<typeof TransactionSchema>;

export type SummarizedTransaction = {
    asset: string,
    from_address: string,
    to_address: string,
    amount: number,
    /** At least one summed transfer only had a lower bound ("> 999 T"), so the real total is larger. */
    lowerBound: boolean,
}

export const QueryFilterSchema = z.object({
    start: utcDate,
    end: utcDate,
    /** Empty string means all assets. */
    asset: z.string(),
    /** Keep only the N largest edges of each asset; 0 keeps all. */
    count: z.coerce.number().int().min(0),
    dangleCount: z.coerce.number().int().min(0),
});

export type QueryFilter = z.infer<typeof QueryFilterSchema>;

export const UpdateQueryFilterSchema = z.object({
    date: utcDate,
    field: z.enum(["start", "end"]),
});
