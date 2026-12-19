import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import { parseExportFiles, type Log } from "./src/csvExports.ts";

const DATA_DIR = path.resolve(import.meta.dirname, "data");

/**
 * Every BscScan CSV export in data/, merged. Without a data/ folder (e.g. a GitHub Pages build)
 * there is no bundled data and the app asks for CSV uploads instead.
 */
function readExports(log: Log) {
    if (!existsSync(DATA_DIR)) {
        log.info(`csv-data: no ${DATA_DIR} folder, so no bundled data; CSV exports can be uploaded in the page.`);
        return [];
    }
    const files = readdirSync(DATA_DIR)
        .filter((file) => file.endsWith(".csv"))
        .map((name) => ({ name, content: readFileSync(path.join(DATA_DIR, name), "utf8") }));
    return parseExportFiles(files, log);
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
    // Relative asset paths, so the build also works from a sub-path such as https://<user>.github.io/bscscan-graph/.
    base: "./",
    plugins: [csvData(), buildFooter()],
});
