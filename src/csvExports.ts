// Turns BscScan CSV exports into rows the app can validate. Used at build time by the csv-data
// plugin (vite.config.ts) and in the browser for uploaded files, so it must not use Node APIs.
import { parse } from "csv-parse/browser/esm/sync";
import { parseAmount } from "./utils";

export type Row = Record<string, string>;
export type Log = { info: (message: string) => void, warn: (message: string) => void };
export type ExportFile = { name: string, content: string };

/** Column names used by a token page export ("export-token-<contract>.csv") -> advanced filter export names. */
const COLUMN_ALIASES: Record<string, string> = {
    "DateTime (UTC)": "Date Time (UTC)",
    "BlockNo": "Block",
    "Method": "Action",
    "From_Nametag": "From_NameTag",
    "To_Nametag": "To_NameTag",
};

const HTML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Exports keep some HTML escaping, e.g. amounts above BscScan's display cap are "&gt; 999 T". */
function decodeHtmlEntities(value: string) {
    return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
        if (name[0] === "#") {
            return String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
        }
        return HTML_ENTITIES[name.toLowerCase()] ?? entity;
    });
}

/** Rows of one export, with token page export columns renamed to the advanced filter export names. */
export function parseExportFile({ name, content }: ExportFile, log: Log): Row[] {
    const records: Row[] = parse(content, {
        bom: true,                                                                // Exports start with a byte-order mark.
        columns: (header: string[]) => header.map((column) => COLUMN_ALIASES[column.trim()] ?? column.trim()), // "Action " -> "Action"
        relax_column_count: true,                                                 // Token exports end every row with an extra "".
        cast: (value: string) => decodeHtmlEntities(value.trim()),                // " " name tags -> "" (the trim option skips quoted fields)
        skip_empty_lines: true,
    });
    if (records.length > 0 && !("Date Time (UTC)" in records[0])) {
        log.warn(`csv-data: skipped ${name}: it has no "Date Time (UTC)" column (exported with "Age"?). Re-export it with Date Time (UTC) shown.`);
        return [];
    }
    // A token page export has no Asset, Type or Txn Fee column, but its file name carries the token contract.
    const contract = /^export-token-(0x[0-9a-f]{40})/i.exec(name)?.[1]?.toLowerCase();
    const defaults: Row = contract ? { "Contract": contract, "Type": "BEP-20", "Txn Fee": "" } : {};
    return records.map((row) => ({ ...defaults, ...row, file_name: name }));
}

const transferKey = (row: Row) => [row["Transaction Hash"], row.From, row.To].join("|").toLowerCase();

/** Amounts from different export types agree to within BscScan's rounding ("372.25 M" vs "372,252,361.37"). */
const sameAmount = (a: number, b: number) => Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b));

/**
 * Token page exports don't name their asset, and advanced filter exports don't give the contract.
 * Each token export is named after the asset its transfers have in the advanced exports, and every
 * row of that asset gets the contract, so the app can link to the token page. Rows that were linked
 * before (e.g. the bundled data.json) keep their asset and contract and count towards the result.
 */
export function linkAssetsToContracts(rows: Row[], log: Log) {
    const namedTransfers = new Map<string, { asset: string, amount: number }[]>();
    const contractByAsset = new Map<string, string>();
    for (const row of rows) {
        if (row.Asset) {
            const key = transferKey(row);
            namedTransfers.set(key, [...namedTransfers.get(key) ?? [], { asset: row.Asset, amount: parseAmount(row.Amount) }]);
            if (row.Contract) {
                contractByAsset.set(row.Asset, row.Contract);
            }
        }
    }

    const tokenRowsByFile = new Map<string, Row[]>();
    for (const row of rows.filter((row) => !row.Asset && row.Contract)) {
        tokenRowsByFile.set(row.file_name, [...tokenRowsByFile.get(row.file_name) ?? [], row]);
    }
    for (const [file, tokenRows] of tokenRowsByFile) {
        const votes = new Map<string, number>();
        for (const row of tokenRows) {
            const amount = parseAmount(row.Amount);
            for (const named of namedTransfers.get(transferKey(row)) ?? []) {
                if (sameAmount(named.amount, amount)) {
                    votes.set(named.asset, (votes.get(named.asset) ?? 0) + 1);
                }
            }
        }
        const contract = tokenRows[0].Contract;
        const asset = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (!asset) {
            log.warn(`csv-data: no transfer in ${file} also appears in an advanced filter export, so its asset is unknown; it is shown as ${contract}.`);
        }
        for (const row of tokenRows) {
            row.Asset = asset ?? contract;
        }
        contractByAsset.set(asset ?? contract, contract);
    }

    for (const row of rows) {
        if (!row.Contract) {
            row.Contract = contractByAsset.get(row.Asset) ?? "";
        }
    }
}

/** Merges BscScan CSV exports into one array of rows. */
export function parseExportFiles(files: ExportFile[], log: Log) {
    const rows = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).flatMap((file) => parseExportFile(file, log));
    linkAssetsToContracts(rows, log);
    log.info(`csv-data: ${rows.length} row(s) from ${files.length} file(s)`);
    return rows;
}
