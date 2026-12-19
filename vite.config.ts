import { execSync } from "node:child_process";
import { defineConfig, type Plugin } from "vite";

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
    plugins: [buildFooter()],
});
