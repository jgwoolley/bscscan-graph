import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { defineConfig, type Plugin } from "vite";
import { parseAmount } from "./src/utils.ts";

const DATA_DIR = path.resolve(import.meta.dirname, "data");

/** Column names used by a token page export ("export-token-<contract>.csv") -> advanced filter export names. */
const COLUMN_ALIASES: Record<string, string> = {
    "DateTime (UTC)": "Date Time (UTC)",
    "BlockNo": "Block",
    "Method": "Action",
    "From_Nametag": "From_NameTag",
    "To_Nametag": "To_NameTag",
};

type Row = Record<string, string>;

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
type Log = { info: (message: string) => void, warn: (message: string) => void };

function readExport(file: string, log: Log): Row[] {
    const records: Row[] = parse(readFileSync(path.join(DATA_DIR, file)), {
        bom: true,                                                                // Exports start with a byte-order mark.
        columns: (header: string[]) => header.map((name) => COLUMN_ALIASES[name.trim()] ?? name.trim()), // "Action " -> "Action"
        relax_column_count: true,                                                 // Token exports end every row with an extra "".
        cast: (value) => decodeHtmlEntities(value.trim()),                        // " " name tags -> "" (the trim option skips quoted fields)
        skip_empty_lines: true,
    });
    if (records.length > 0 && !("Date Time (UTC)" in records[0])) {
        log.warn(`csv-data: skipped ${file}: it has no "Date Time (UTC)" column (exported with "Age"?). Re-export it with Date Time (UTC) shown.`);
        return [];
    }
    // A token page export has no Asset, Type or Txn Fee column, but its file name carries the token contract.
    const contract = /^export-token-(0x[0-9a-f]{40})/i.exec(file)?.[1]?.toLowerCase();
    const defaults: Row = contract ? { "Contract": contract, "Type": "BEP-20", "Txn Fee": "" } : {};
    return records.map((row) => ({ ...defaults, ...row, file_name: file }));
}

const transferKey = (row: Row) => [row["Transaction Hash"], row.From, row.To].join("|").toLowerCase();

/** Amounts from different export types agree to within BscScan's rounding ("372.25 M" vs "372,252,361.37"). */
const sameAmount = (a: number, b: number) => Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b));

/**
 * Token page exports don't name their asset, and advanced filter exports don't give the contract.
 * Each token export is named after the asset its transfers have in the advanced exports, and every
 * row of that asset gets the contract, so the app can link to the token page.
 */
function linkAssetsToContracts(rows: Row[], log: Log) {
    const namedTransfers = new Map<string, { asset: string, amount: number }[]>();
    for (const row of rows) {
        if (row.Asset) {
            const key = transferKey(row);
            namedTransfers.set(key, [...namedTransfers.get(key) ?? [], { asset: row.Asset, amount: parseAmount(row.Amount) }]);
        }
    }

    const tokenRowsByFile = new Map<string, Row[]>();
    for (const row of rows.filter((row) => !row.Asset && row.Contract)) {
        tokenRowsByFile.set(row.file_name, [...tokenRowsByFile.get(row.file_name) ?? [], row]);
    }
    const contractByAsset = new Map<string, string>();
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
        row.Contract ??= contractByAsset.get(row.Asset) ?? "";
    }
}

/** Merges every BscScan CSV export in data/ into one array of rows. */
function readExports(log: Log) {
    if (!existsSync(DATA_DIR)) {
        throw new Error(`No ${DATA_DIR} directory: put your BscScan CSV exports there.`);
    }
    const files = readdirSync(DATA_DIR).filter((file) => file.endsWith(".csv")).sort();
    const rows = files.flatMap((file) => readExport(file, log));
    linkAssetsToContracts(rows, log);
    log.info(`csv-data: ${rows.length} row(s) from ${files.length} file(s) in ${DATA_DIR}`);
    return rows;
}

/** Serves data/*.csv as /data.json in dev, and writes data.json into the production build. */
function csvData(): Plugin {
    return {
        name: "csv-data",
        configureServer(server) {
            server.middlewares.use("/data.json", (_req, res) => {
                try {
                    const json = JSON.stringify(readExports(server.config.logger));
                    res.setHeader("Content-Type", "application/json");
                    res.end(json);
                } catch (error) {
                    server.config.logger.error(String(error));
                    res.statusCode = 500;
                    res.end(String(error));
                }
            });
            // Reload the page when an export is added, changed or removed.
            server.watcher.add(DATA_DIR);
            let timer: ReturnType<typeof setTimeout> | undefined;
            const reload = (file: string) => {
                if (file.startsWith(DATA_DIR) && file.endsWith(".csv")) {
                    // Copying a file fires "add" then "change": reload once.
                    clearTimeout(timer);
                    timer = setTimeout(() => server.ws.send({ type: "full-reload" }), 200);
                }
            };
            server.watcher.on("add", reload).on("change", reload).on("unlink", reload);
        },
        generateBundle() {
            this.emitFile({ type: "asset", fileName: "data.json", source: JSON.stringify(readExports({ info: (m) => this.info(m), warn: (m) => this.warn(m) })) });
        },
    };
}

function git(args: string) {
    try {
        return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
        return "";
    }
}

/** https URL of the commit on GitHub/GitLab, from the `origin` remote (credentials stripped). */
function commitUrl(sha: string) {
    const remote = git("remote get-url origin")
        .replace(/\.git$/, "")
        .replace(/^ssh:\/\//, "")
        .replace(/^https?:\/\//, "")
        .replace(/^[^@/]+@/, "")
        .replace(/^([^:/]+):/, "$1/");
    if (!remote || !sha) {
        return "#";
    }
    const host = remote.split("/")[0];
    return `https://${remote}/${host.includes("gitlab") ? "-/commit" : "commit"}/${sha}`;
}

/** Fills in the "Built <time ago>" footer placeholders in index.html. */
function buildFooter(): Plugin {
    const sha = git("rev-parse HEAD");
    const values: Record<string, string> = {
        __BUILD_TIME__: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
        __COMMIT_SHA__: sha.slice(0, 12) || "unknown",
        __COMMIT_URL__: commitUrl(sha),
    };
    return {
        name: "build-footer",
        transformIndexHtml: (html) => html.replace(/__BUILD_TIME__|__COMMIT_SHA__|__COMMIT_URL__/g, (key) => values[key]),
    };
}

export default defineConfig({
    plugins: [csvData(), buildFooter()],
});
