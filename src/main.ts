import cytoscape from "cytoscape";
import * as z from "zod";
import "./style.css";
import { fetchTransactions } from "./fetchTransactions";
import { QueryFilterSchema, UpdateQueryFilterSchema, type QueryFilter, type SummarizedTransaction, type Transaction } from "./schemas";
import { filterByAsset, summarizeTransactions } from "./summarizeTransactions";
import { assetSymbol, createAddressLabel, formatAmount, incrementMap, toDateTimeLocalValue } from "./utils";

function getElement<T extends HTMLElement>(selector: string) {
    const element = document.querySelector<T>(selector);
    if (!element) {
        throw new Error(`Missing element: ${selector}`);
    }
    return element;
}

const filterForm = getElement<HTMLFormElement>('#filter-form');
const updateForm = getElement<HTMLFormElement>('#filter-update-form');
const startInput = getElement<HTMLInputElement>('#dt-start');
const endInput = getElement<HTMLInputElement>('#dt-end');
const assetSelect = getElement<HTMLSelectElement>('#dt-asset');
const countInput = getElement<HTMLInputElement>('#dt-count');
const dangleCountInput = getElement<HTMLInputElement>('#dt-dangleCount');
const updateDateSelect = getElement<HTMLSelectElement>('#dt-update-date');
const selectedLink = getElement<HTMLAnchorElement>('#selected-address');
const summaryTableBody = getElement<HTMLTableSectionElement>('#transactionSummaryByDirectionByWallet');
const summaryPrev = getElement<HTMLButtonElement>('#summary-prev');
const summaryNext = getElement<HTMLButtonElement>('#summary-next');
const summaryPageInfo = getElement<HTMLSpanElement>('#summary-page-info');
const summaryPageSize = getElement<HTMLSelectElement>('#summary-page-size');
const status = getElement<HTMLParagraphElement>('#status');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;
const MIN_EDGE_WIDTH = 0.5;
const MAX_EDGE_WIDTH = 12;

function appendOption(select: HTMLSelectElement, value: string, text: string) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
}

function countBy(transactions: Transaction[], key: (tx: Transaction) => string) {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
        incrementMap(counts, key(tx), 1);
    }
    return counts;
}

function readFilterForm(): QueryFilter | undefined {
    const formData = Object.fromEntries(new FormData(filterForm));
    const result = QueryFilterSchema.safeParse(formData);
    if (result.error) {
        console.error(z.prettifyError(result.error), formData);
        alert(`Invalid search form:\n${z.prettifyError(result.error)}`);
        return;
    }
    return result.data;
}

function writeSearchParams(filter: QueryFilter) {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('start', filter.start.getTime().toString());
    url.searchParams.set('end', filter.end.getTime().toString());
    url.searchParams.set('asset', filter.asset);
    url.searchParams.set('count', filter.count.toString());
    url.searchParams.set('dangleCount', filter.dangleCount.toString());
    history.replaceState(null, '', url);
}

/** Copies any filter values in the URL into the search form. */
function applySearchParams() {
    const params = new URLSearchParams(location.search);
    const asset = params.get('asset');
    if (asset !== null && [...assetSelect.options].some(option => option.value === asset)) {
        assetSelect.value = asset;
    }
    for (const [name, input] of [['start', startInput], ['end', endInput]] as const) {
        const value = params.get(name);
        if (value !== null && /^\d+$/.test(value)) {
            input.value = toDateTimeLocalValue(new Date(Number(value)));
        }
    }
    const count = params.get('count');
    if (count !== null) {
        countInput.value = count;
    }
    const dangleCount = params.get('dangleCount');
    if (dangleCount !== null) {
        dangleCountInput.value = dangleCount;
    }
}

/** Default time window: the first to the last transaction of the selected asset. */
function applyDefaultTimeWindow(transactions: Transaction[]) {
    const times = filterByAsset(transactions, assetSelect.value).map(tx => tx["Date Time (UTC)"].getTime());
    if (times.length === 0) {
        return;
    }
    if (startInput.value === '') {
        startInput.value = toDateTimeLocalValue(new Date(Math.min(...times)));
    }
    if (endInput.value === '') {
        // Round up: the form has minute precision and the end time is inclusive.
        endInput.value = toDateTimeLocalValue(new Date(Math.ceil(Math.max(...times) / ONE_MINUTE_MS) * ONE_MINUTE_MS));
    }
}

/** Dates with a transaction of the selected asset, for the "Update Search Form" date picker. */
function updateDateOptions(transactions: Transaction[]) {
    const previous = updateDateSelect.value;
    const countByDate = countBy(filterByAsset(transactions, assetSelect.value), tx => tx.Date);
    updateDateSelect.replaceChildren();
    for (const [date, count] of [...countByDate].sort((a, b) => a[0].localeCompare(b[0]))) {
        appendOption(updateDateSelect, date, `${date} (${count})`);
    }
    if (countByDate.has(previous)) {
        updateDateSelect.value = previous;
    }
}

function setupForms(transactions: Transaction[], onFilter: (filter: QueryFilter) => void) {
    assetSelect.replaceChildren();
    appendOption(assetSelect, '', `All assets (${transactions.length})`);
    for (const [asset, count] of [...countBy(transactions, tx => tx.Asset)].sort((a, b) => b[1] - a[1])) {
        appendOption(assetSelect, asset, `${asset} (${count})`);
    }
    // Default to the most common asset; a single token is far more readable than all of them.
    if (assetSelect.options.length > 1) {
        assetSelect.selectedIndex = 1;
    }
    assetSelect.addEventListener('change', () => updateDateOptions(transactions));

    updateForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const formData = Object.fromEntries(new FormData(updateForm));
        const result = UpdateQueryFilterSchema.safeParse(formData);
        if (result.error) {
            console.error(z.prettifyError(result.error), formData);
            alert('Failed to update the search form');
            return;
        }
        const {date, field} = result.data;
        if (field === 'start') {
            startInput.value = toDateTimeLocalValue(date);
        } else {
            // End of the selected day.
            endInput.value = toDateTimeLocalValue(new Date(date.getTime() + ONE_DAY_MS - ONE_MINUTE_MS));
        }
    });

    filterForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const filter = readFilterForm();
        if (filter) {
            writeSearchParams(filter);
            onFilter(filter);
        }
    });
}

/** In, out and net amount per wallet, one row per asset: amounts of different tokens are never added up. */
function renderSummaryTable(summarizedTransactions: SummarizedTransaction[], labelByAddress: Map<string, string>) {
    const inByKey = new Map<string, number>();
    const outByKey = new Map<string, number>();
    const lowerBoundIn = new Set<string>();
    const lowerBoundOut = new Set<string>();
    for (const tx of summarizedTransactions) {
        const outKey = `${tx.from_address}\t${tx.asset}`;
        const inKey = `${tx.to_address}\t${tx.asset}`;
        incrementMap(outByKey, outKey, tx.amount);
        incrementMap(inByKey, inKey, tx.amount);
        if (tx.lowerBound) {
            lowerBoundOut.add(outKey);
            lowerBoundIn.add(inKey);
        }
    }
    // "≥": the total includes a transfer BscScan only showed as "> 999 T".
    const atLeast = (amount: number, lowerBound: boolean) => `${lowerBound ? '≥ ' : ''}${formatAmount(amount)}`;
    // Net = in - out: an understated "in" understates net, an understated "out" overstates it.
    const netLabel = (net: number, inLowerBound: boolean, outLowerBound: boolean) =>
        inLowerBound && outLowerBound ? '?' : `${inLowerBound ? '≥ ' : outLowerBound ? '≤ ' : ''}${formatAmount(net)}`;

    const rows = [...new Set([...inByKey.keys(), ...outByKey.keys()])]
        .map(key => {
            const [address, asset] = key.split('\t');
            const amountIn = inByKey.get(key) ?? 0;
            const amountOut = outByKey.get(key) ?? 0;
            return {address, asset, amountIn, amountOut, net: amountIn - amountOut, inLowerBound: lowerBoundIn.has(key), outLowerBound: lowerBoundOut.has(key)};
        })
        .sort((a, b) => a.asset.localeCompare(b.asset) || b.net - a.net);

    summary.rows = rows.map(({address, asset, amountIn, amountOut, net, inLowerBound, outLowerBound}) => [
        labelByAddress.get(address) ?? createAddressLabel(address),
        assetSymbol(asset),
        atLeast(amountIn, inLowerBound),
        atLeast(amountOut, outLowerBound),
        netLabel(net, inLowerBound, outLowerBound),
    ]);
    summary.page = 0;
    renderSummaryPage();
}

/** The table can have hundreds of rows; the graph is the main view, so it shows one short page at a time. */
const summary = {rows: [] as string[][], page: 0};

function renderSummaryPage() {
    const pageSize = Number(summaryPageSize.value);
    const pageCount = Math.max(1, Math.ceil(summary.rows.length / pageSize));
    summary.page = Math.min(Math.max(summary.page, 0), pageCount - 1);
    const first = summary.page * pageSize;
    const pageRows = summary.rows.slice(first, first + pageSize);

    summaryTableBody.replaceChildren(...pageRows.map(cells => {
        const tr = document.createElement('tr');
        for (const text of cells) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
        }
        return tr;
    }));
    summaryPageInfo.textContent = summary.rows.length === 0
        ? 'No rows'
        : `Rows ${first + 1}–${first + pageRows.length} of ${summary.rows.length}`;
    summaryPrev.disabled = summary.page === 0;
    summaryNext.disabled = summary.page >= pageCount - 1;
}

summaryPrev.addEventListener('click', () => { summary.page--; renderSummaryPage(); });
summaryNext.addEventListener('click', () => { summary.page++; renderSummaryPage(); });
summaryPageSize.addEventListener('change', () => { summary.page = 0; renderSummaryPage(); });

function renderGraph(cy: cytoscape.Core, summarizedTransactions: SummarizedTransaction[], labelByAddress: Map<string, string>, dangleCount: number) {
    // Edge widths are relative to the largest edge of the same asset.
    const maxAmountByAsset = new Map<string, number>();
    for (const tx of summarizedTransactions) {
        maxAmountByAsset.set(tx.asset, Math.max(maxAmountByAsset.get(tx.asset) ?? 0, tx.amount));
    }

    cy.elements().remove();
    for (const tx of summarizedTransactions) {
        for (const address of [tx.from_address, tx.to_address]) {
            if (cy.getElementById(address).empty()) {
                cy.add({
                    group: 'nodes',
                    data: { id: address, label: labelByAddress.get(address) ?? createAddressLabel(address) },
                });
            }
        }
        const maxAmount = maxAmountByAsset.get(tx.asset) || 1;
        cy.add({
            group: 'edges',
            data: {
                id: `${tx.asset}\t${tx.from_address}\t${tx.to_address}`,
                source: tx.from_address,
                target: tx.to_address,
                asset: tx.asset,
                amount: tx.amount,
                width: MIN_EDGE_WIDTH + (MAX_EDGE_WIDTH - MIN_EDGE_WIDTH) * Math.max(0, tx.amount) / maxAmount,
                prettyAmount: `${tx.lowerBound ? '≥ ' : ''}${formatAmount(tx.amount, tx.asset)}`,
            },
        });
    }

    if (dangleCount !== 0) {
        cy.nodes().filter(node => node.degree(false) < dangleCount).remove();
    }

    cy.layout({
        name: 'cose',
        nodeRepulsion: () => 6_000_000, // Default is ~4000. Increase dramatically to push nodes apart.
        idealEdgeLength: () => 50,      // Target length of edges.
        nodeOverlap: 50,                // Extra padding to prevent node collisions.
        gravity: 0.1,                   // Low values stop nodes from pulling toward the center.
        componentSpacing: 150,          // Space between disconnected graph components.
    }).run();
}

function setupSelection(cy: cytoscape.Core, contractByAsset: Map<string, string>, getView: () => {filter: QueryFilter, transactionCountByAddress: Map<string, number>}) {
    cy.on('select', 'node', (evt) => {
        const {id, label} = evt.target.data();
        const {filter, transactionCountByAddress} = getView();
        const contract = contractByAsset.get(filter.asset);
        selectedLink.href = contract
            ? `https://bscscan.com/token/${contract}?a=${id}#transactions`
            : `https://bscscan.com/address/${id}#tokentxns`;
        selectedLink.textContent = `${label} (${transactionCountByAddress.get(id) ?? 0} transactions in the selected window)`;
    });

    cy.on('select', 'edge', (evt) => {
        const {source, target, asset} = evt.target.data();
        const {start, end} = getView().filter;
        const params = new URLSearchParams({
            txntype: '2',
            fadd: `${source},${target}`,
            tadd: `${source},${target}`,
            age: `${toDateTimeLocalValue(start)}~${toDateTimeLocalValue(end)}`,
        });
        selectedLink.href = `https://bscscan.com/advanced-filter?${params}`;
        selectedLink.textContent = `${cy.getElementById(source).data('label')} <-> ${cy.getElementById(target).data('label')} (${assetSymbol(asset)})`;
    });
}

async function main() {
    const transactions = await fetchTransactions();
    if (!transactions) {
        status.textContent = 'Failed to load data.json. Put BscScan CSV exports in data/ and restart `npm run dev` (see the console for details).';
        return;
    }
    status.textContent = `Loaded ${transactions.length} transactions.`;

    // Only known when a token page export of the asset is in data/.
    const contractByAsset = new Map(transactions.filter(tx => tx.Contract !== '').map(tx => [tx.Asset, tx.Contract]));

    const cy = cytoscape({
        container: getElement('#cy'),
        style: [
            {
                selector: 'node',
                style: { label: 'data(label)' },
            },
            {
                selector: 'edge',
                style: {
                    'width': 'data(width)',
                    'label': 'data(prettyAmount)',
                    'curve-style': 'bezier',
                    'target-arrow-shape': 'triangle',
                    'text-rotation': 'autorotate',
                },
            },
        ],
    });

    let view = {filter: undefined as QueryFilter | undefined, transactionCountByAddress: new Map<string, number>()};
    const query = (filter: QueryFilter) => {
        const {summarizedTransactions, labelByAddress, transactionCountByAddress} = summarizeTransactions({filter, transactions});
        view = {filter, transactionCountByAddress};
        renderSummaryTable(summarizedTransactions, labelByAddress);
        renderGraph(cy, summarizedTransactions, labelByAddress, filter.dangleCount);
    };

    setupForms(transactions, query);
    applySearchParams();
    applyDefaultTimeWindow(transactions);
    updateDateOptions(transactions);
    setupSelection(cy, contractByAsset, () => ({filter: view.filter!, transactionCountByAddress: view.transactionCountByAddress}));

    const filter = readFilterForm();
    if (filter) {
        query(filter);
    }
}

main();
