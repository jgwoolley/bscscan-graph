import "./style.css";
import { detectMarket } from "./analysis/market";
import { labelsByAddress } from "./analysis/wallets";
import type { ViewContext, ViewModule } from "./app/context";
import { createStore, VIEWS, type Dataset, type View } from "./app/store";
import { linkAssetsToContracts, parseExportFile, type Log } from "./csvExports";
import { fetchBundledRows, toTransactions } from "./fetchTransactions";
import type { QueryFilter } from "./schemas";
import { filterByAsset } from "./summarizeTransactions";
import { createDataView } from "./ui/dataView";
import { el, getElement } from "./ui/dom";
import { createEventsView } from "./ui/eventsView";
import { assetTimeRange, createFilters } from "./ui/filters";
import { createGraphView } from "./ui/graphView";
import { createMarketView } from "./ui/marketView";
import { createWalletsView } from "./ui/walletsView";

const store = createStore();
/** The link the page was opened with; the URL is rewritten on every change, so read it once. */
const initialParams = new URLSearchParams(location.search);
const status = getElement<HTMLParagraphElement>('#status');
const tabsHost = getElement<HTMLElement>('#tabs');
const viewsHost = getElement<HTMLElement>('#views');

// ---- data ------------------------------------------------------------------------------------

const dataView = createDataView(store, {
    addFiles: (files) => { void addUploadedFiles(files); },
    clearUploads: () => {
        store.state.dataset.uploadedRowsByFile.clear();
        dataView.clearMessages();
        rebuildDataset();
    },
});

const log: Log = {
    info: (message) => console.info(message),
    warn: (message) => { console.warn(message); dataView.message(message.replace(/^csv-data: /, ''), 'warning'); },
};

function rebuildDataset() {
    const { dataset } = store.state;
    const rows = [...dataset.bundledRows, ...[...dataset.uploadedRowsByFile.values()].flat()].map(row => ({ ...row }));
    linkAssetsToContracts(rows, log);
    const transactions = toTransactions(rows);
    const counts = new Map<string, number>();
    for (const tx of transactions) {
        counts.set(tx.Asset, (counts.get(tx.Asset) ?? 0) + 1);
    }
    const next: Dataset = {
        ...dataset,
        transactions,
        contractByAsset: new Map(transactions.filter(tx => tx.Contract !== '').map(tx => [tx.Asset, tx.Contract])),
        assetOrder: [...counts].sort((a, b) => b[1] - a[1]).map(([asset]) => asset),
    };
    store.update('dataset', next);
    store.update('filter', nextFilter(next, store.state.filter));
    if (store.state.selection && !transactions.some(tx => tx.From === (store.state.selection as { address?: string }).address || tx.To === (store.state.selection as { address?: string }).address)) {
        store.update('selection', null);
    }
}

/** Keeps the current filter when its asset still exists; otherwise the most common asset over its whole range. */
function nextFilter(dataset: Dataset, current: QueryFilter | undefined): QueryFilter | undefined {
    if (dataset.transactions.length === 0) {
        return undefined;
    }
    if (current && (current.asset === '' || dataset.assetOrder.includes(current.asset))) {
        return current;
    }
    const asset = dataset.assetOrder[0];
    const [start, end] = assetTimeRange(dataset.transactions, asset)!;
    return { asset, start: new Date(start), end: new Date(end), count: 0, dangleCount: 2 };
}

async function addUploadedFiles(files: File[]) {
    dataView.clearMessages();
    const csvFiles = files.filter(file => /\.csv$/i.test(file.name) || file.type === 'text/csv');
    if (csvFiles.length < files.length) {
        dataView.message(`Ignored ${files.length - csvFiles.length} file(s) that are not CSV.`, 'warning');
    }
    for (const file of csvFiles) {
        try {
            const rows = parseExportFile({ name: file.name, content: await file.text() }, log);
            // A separate source name, so a file that is also bundled counts once instead of twice.
            store.state.dataset.uploadedRowsByFile.set(file.name, rows.map(row => ({ ...row, file_name: `upload: ${file.name}` })));
            if (rows.length > 0) {
                dataView.message(`${file.name}: ${rows.length} rows`);
            }
        } catch (error) {
            log.warn(`Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    if (csvFiles.length > 0) {
        const wasEmpty = store.state.dataset.transactions.length === 0;
        rebuildDataset();
        if (wasEmpty) {
            applyUrl(); // a shared link whose data arrives by upload
        }
        store.update('view', 'graph');
    }
}

// ---- URL <-> state --------------------------------------------------------------------------

function applyUrl(params = initialParams) {
    const view = params.get('view');
    if (view && (VIEWS as readonly string[]).includes(view)) {
        store.update('view', view as View);
    }
    const filter = store.state.filter;
    if (!filter) {
        return;
    }
    const { dataset } = store.state;
    const next = { ...filter };
    const asset = params.get('asset');
    if (asset !== null && (asset === '' || dataset.assetOrder.includes(asset))) {
        next.asset = asset;
        const range = assetTimeRange(dataset.transactions, asset);
        if (range) {
            next.start = new Date(range[0]);
            next.end = new Date(range[1]);
        }
    }
    for (const key of ['start', 'end'] as const) {
        const value = params.get(key);
        if (value !== null && /^\d+$/.test(value)) {
            next[key] = new Date(Number(value));
        }
    }
    for (const key of ['count', 'dangleCount'] as const) {
        const value = params.get(key);
        if (value !== null && /^\d+$/.test(value)) {
            next[key] = Number(value);
        }
    }
    if (next.end < next.start) {
        [next.start, next.end] = [next.end, next.start];
    }
    store.update('filter', next);
}

function writeUrl() {
    const { filter, view } = store.state;
    const url = new URL(location.href);
    url.search = '';
    if (filter) {
        url.searchParams.set('asset', filter.asset);
        url.searchParams.set('start', String(filter.start.getTime()));
        url.searchParams.set('end', String(filter.end.getTime()));
        url.searchParams.set('count', String(filter.count));
        url.searchParams.set('dangleCount', String(filter.dangleCount));
    }
    url.searchParams.set('view', view);
    history.replaceState(null, '', url);
}

// ---- views -----------------------------------------------------------------------------------

const views: Record<View, { label: string, module: ViewModule }> = {
    graph: { label: 'Graph', module: createGraphView(store) },
    wallets: { label: 'Wallets', module: createWalletsView(store) },
    market: { label: 'Market', module: createMarketView(store) },
    events: { label: 'Events', module: createEventsView(store) },
    data: { label: 'Data', module: dataView },
};
const tabButtons = new Map<View, HTMLButtonElement>();
for (const view of VIEWS) {
    const tab = el('button', { type: 'button', role: 'tab', id: `tab-${view}`, onclick: () => store.update('view', view) }, views[view].label);
    tabButtons.set(view, tab);
    tabsHost.appendChild(tab);
    views[view].module.element.hidden = true;
    views[view].module.element.setAttribute('role', 'tabpanel');
    views[view].module.element.setAttribute('aria-labelledby', `tab-${view}`);
    viewsHost.appendChild(views[view].module.element);
}

let context: ViewContext | undefined;
let version = 0;
const renderedVersion = new Map<View, number>();

function buildContext(): ViewContext | undefined {
    const { filter, dataset } = store.state;
    if (!filter) {
        return undefined;
    }
    const windowAll = dataset.transactions.filter(tx => tx["Date Time (UTC)"] >= filter.start && tx["Date Time (UTC)"] <= filter.end);
    const window = filterByAsset(windowAll, filter.asset);
    return {
        all: dataset.transactions,
        windowAll,
        window,
        filter,
        labels: labelsByAddress(dataset.transactions),
        market: filter.asset === '' ? undefined : detectMarket(windowAll, filter.asset),
        version: ++version,
    };
}

function showActiveView() {
    const { view } = store.state;
    for (const [name, { module }] of Object.entries(views) as [View, { module: ViewModule }][]) {
        const active = name === view;
        module.element.hidden = !active;
        tabButtons.get(name)?.setAttribute('aria-selected', String(active));
        if (active && context && renderedVersion.get(name) !== context.version) {
            renderedVersion.set(name, context.version);
            module.render(context);
        }
    }
}

function updateStatus() {
    const { dataset } = store.state;
    const uploaded = dataset.uploadedRowsByFile.size;
    status.textContent = dataset.transactions.length === 0
        ? 'No data loaded. Add BscScan CSV exports in the Data tab.'
        : `${dataset.transactions.length.toLocaleString()} transactions · ${dataset.assetOrder.length} assets${uploaded ? ` · ${uploaded} uploaded file${uploaded === 1 ? '' : 's'}` : ''}`;
}

store.subscribe((changes) => {
    if (changes.has('dataset') || changes.has('filter')) {
        context = buildContext();
        updateStatus();
        if (!context && store.state.view !== 'data') {
            store.update('view', 'data');
        }
    }
    if (changes.has('dataset') || changes.has('filter') || changes.has('view')) {
        showActiveView();
        writeUrl();
    }
});

createFilters(store, getElement('#filters'));

// ---- start -----------------------------------------------------------------------------------

async function main() {
    store.state.dataset.bundledRows = await fetchBundledRows();
    rebuildDataset();
    await Promise.resolve(); // let the dataset/filter notification run before the URL overrides them
    applyUrl();
    if (store.state.dataset.transactions.length === 0) {
        store.update('view', 'data');
    }
}

void main();
