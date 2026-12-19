import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { defineConfig, type Plugin } from "vite";
import { TOKEN_CONTRACTS } from "./src/utils.ts";

const DATA_DIR = path.resolve(import.meta.dirname, "data");

/** Column names used by a token page export ("export-token-<contract>.csv") -> advanced filter export names. */
const COLUMN_ALIASES: Record<string, string> = {
    "DateTime (UTC)": "Date Time (UTC)",
    "BlockNo": "Block",
    "Method": "Action",
    "From_Nametag": "From_NameTag",
    "To_Nametag": "To_NameTag",
};

const ASSET_BY_CONTRACT = new Map(Object.entries(TOKEN_CONTRACTS).map(([asset, contract]) => [contract.toLowerCase(), asset]));

/** Fills in the columns a token page export leaves out; its file name carries the token contract. */
function tokenExportDefaults(file: string): Record<string, string> {
    const contract = /^export-token-(0x[0-9a-f]{40})/i.exec(file)?.[1]?.toLowerCase();
    if (!contract) {
        return {};
    }
    return { "Asset": ASSET_BY_CONTRACT.get(contract) ?? contract, "Type": "BEP-20", "Txn Fee": "" };
}

type Log = { info: (message: string) => void, warn: (message: string) => void };

function readExport(file: string, log: Log) {
    const records: Record<string, string>[] = parse(readFileSync(path.join(DATA_DIR, file)), {
        bom: true,                                                                // Exports start with a byte-order mark.
        columns: (header: string[]) => header.map((name) => COLUMN_ALIASES[name.trim()] ?? name.trim()), // "Action " -> "Action"
        relax_column_count: true,                                                 // Token exports end every row with an extra "".
        cast: (value) => value.trim(),                                            // " " name tags -> "" (the trim option skips quoted fields)
        skip_empty_lines: true,
    });
    if (records.length > 0 && !("Date Time (UTC)" in records[0])) {
        log.warn(`csv-data: skipped ${file}: it has no "Date Time (UTC)" column (exported with "Age"?). Re-export it with Date Time (UTC) shown.`);
        return [];
    }
    const defaults = tokenExportDefaults(file);
    return records.map((row) => ({ ...defaults, ...row, file_name: file }));
}

/** Merges every BscScan CSV export in data/ into one array of rows. */
function readExports(log: Log) {
    if (!existsSync(DATA_DIR)) {
        throw new Error(`No ${DATA_DIR} directory: put your BscScan CSV exports there.`);
    }
    const files = readdirSync(DATA_DIR).filter((file) => file.endsWith(".csv")).sort();
    const rows = files.flatMap((file) => readExport(file, log));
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
