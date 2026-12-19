import cytoscape from "cytoscape";
import * as z from "zod";
import "./style.css";
import { countTransactions } from "./countTransactions";
import { fetchTransactions } from "./fetchTransactions";
import { QueryFilterSchema, UpdateQueryFilterSchema, type CountTransactionsResult, type QueryFilter, type SummarizedTransaction, type Transaction } from "./schemas";
import { summarizeTransactions } from "./summarizeTransactions";
import { createAddressLabel, determineNodeShape, formatAmount, incrementMap, TOKEN_CONTRACTS, toDateTimeLocalValue } from "./utils";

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
const onlyTeamsInput = getElement<HTMLInputElement>('#dt-onlyTeams');
const dangleCountInput = getElement<HTMLInputElement>('#dt-dangleCount');
const updateDateSelect = getElement<HTMLSelectElement>('#dt-update-date');
const selectedLink = getElement<HTMLAnchorElement>('#selected-address');
const summaryTableBody = getElement<HTMLTableSectionElement>('#transactionSummaryByDirectionByWallet');
const status = getElement<HTMLParagraphElement>('#status');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

function appendOption(select: HTMLSelectElement, value: string, text: string) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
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
    url.searchParams.set('onlyTeams', filter.onlyTeams.toString());
    url.searchParams.set('dangleCount', filter.dangleCount.toString());
    history.replaceState(null, '', url);
}

/** Copies any filter values in the URL into the search form. */
function applySearchParams() {
    const params = new URLSearchParams(location.search);
    for (const [name, input] of [['start', startInput], ['end', endInput]] as const) {
        const value = params.get(name);
        if (value !== null && /^\d+$/.test(value)) {
            input.value = toDateTimeLocalValue(new Date(Number(value)));
        }
    }
    const asset = params.get('asset');
    if (asset !== null && [...assetSelect.options].some(option => option.value === asset)) {
        assetSelect.value = asset;
    }
    const count = params.get('count');
    if (count !== null) {
        countInput.value = count;
    }
    const dangleCount = params.get('dangleCount');
    if (dangleCount !== null) {
        dangleCountInput.value = dangleCount;
    }
    const onlyTeams = params.get('onlyTeams');
    if (onlyTeams !== null) {
        onlyTeamsInput.checked = onlyTeams === 'true' || onlyTeams === 'on';
    }
}

function setupForms(counts: CountTransactionsResult, onFilter: (filter: QueryFilter) => void) {
    assetSelect.replaceChildren();
    appendOption(assetSelect, '', 'All assets');
    for (const [asset, count] of counts.transactionCountByAsset) {
        appendOption(assetSelect, asset, `${asset} (${count})`);
    }
    // Default to the most common asset; a single token is far more readable than all of them.
    if (assetSelect.options.length > 1) {
        assetSelect.selectedIndex = 1;
    }

    updateDateSelect.replaceChildren();
    for (const [date, count] of counts.transactionCountByDate) {
        appendOption(updateDateSelect, date, `${date} (${count})`);
    }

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

function renderSummaryTable(summarizedTransactions: SummarizedTransaction[], labelByAddress: Map<string, string>, asset: string) {
    const inByAddress = new Map<string, number>();
    const outByAddress = new Map<string, number>();
    for (const tx of summarizedTransactions) {
        incrementMap(outByAddress, tx.from_address, tx.amount);
        incrementMap(inByAddress, tx.to_address, tx.amount);
    }

    const rows = [...new Set([...inByAddress.keys(), ...outByAddress.keys()])]
        .map(address => {
            const amountIn = inByAddress.get(address) ?? 0;
            const amountOut = outByAddress.get(address) ?? 0;
            return {address, amountIn, amountOut, net: amountIn - amountOut};
        })
        .sort((a, b) => b.net - a.net);

    summaryTableBody.replaceChildren(...rows.map(({address, amountIn, amountOut, net}) => {
        const tr = document.createElement('tr');
        for (const text of [
            labelByAddress.get(address) ?? createAddressLabel(address),
            formatAmount(amountIn, asset),
            formatAmount(amountOut, asset),
            formatAmount(net, asset),
        ]) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
        }
        return tr;
    }));
}

function renderGraph(cy: cytoscape.Core, summarizedTransactions: SummarizedTransaction[], labelByAddress: Map<string, string>, dangleCount: number) {
    cy.elements().remove();
    for (const tx of summarizedTransactions) {
        for (const address of [tx.from_address, tx.to_address]) {
            if (cy.getElementById(address).empty()) {
                cy.add({
                    group: 'nodes',
                    data: {
                        id: address,
                        label: labelByAddress.get(address) ?? createAddressLabel(address),
                        shape: determineNodeShape(address),
                    },
                });
            }
        }
        cy.add({
            group: 'edges',
            data: {
                id: `${tx.asset}\t${tx.from_address}\t${tx.to_address}`,
                source: tx.from_address,
                target: tx.to_address,
                amount: tx.amount,
                prettyAmount: formatAmount(tx.amount, tx.asset),
            },
        });
    }

    if (dangleCount !== 0) {
        cy.nodes().filter(node => node.degree(false) < dangleCount).remove();
    }

    // Scale edge widths to the largest edge currently shown.
    const maxAmount = Math.max(1, ...cy.edges().map(edge => edge.data('amount') as number));
    cy.style().selector('edge').style('width', `mapData(amount, 0, ${maxAmount}, 0.5, 12)`).update();

    cy.layout({
        name: 'cose',
        nodeRepulsion: () => 6_000_000, // Default is ~4000. Increase dramatically to push nodes apart.
        idealEdgeLength: () => 50,      // Target length of edges.
        nodeOverlap: 50,                // Extra padding to prevent node collisions.
        gravity: 0.1,                   // Low values stop nodes from pulling toward the center.
        componentSpacing: 150,          // Space between disconnected graph components.
    }).run();
}

function setupSelection(cy: cytoscape.Core, counts: CountTransactionsResult, getFilter: () => QueryFilter) {
    cy.on('select', 'node', (evt) => {
        const {id, label} = evt.target.data();
        const contract = TOKEN_CONTRACTS[getFilter().asset];
        selectedLink.href = contract
            ? `https://bscscan.com/token/${contract}?a=${id}#transactions`
            : `https://bscscan.com/address/${id}#tokentxns`;
        selectedLink.textContent = `${label} (${counts.transactionCountByAddress.get(id) ?? 0} Transactions)`;
    });

    cy.on('select', 'edge', (evt) => {
        const {source, target} = evt.target.data();
        const {start, end} = getFilter();
        const params = new URLSearchParams({
            txntype: '2',
            fadd: `${source},${target}`,
            tadd: `${source},${target}`,
            age: `${toDateTimeLocalValue(start)}~${toDateTimeLocalValue(end)}`,
        });
        selectedLink.href = `https://bscscan.com/advanced-filter?${params}`;
        selectedLink.textContent = `${cy.getElementById(source).data('label')} <-> ${cy.getElementById(target).data('label')}`;
    });
}

async function main() {
    const transactions: Transaction[] | undefined = await fetchTransactions();
    if (!transactions) {
        status.textContent = 'Failed to load data.json. Put BscScan CSV exports in data/ and run `python3 build.py`.';
        return;
    }
    status.textContent = `Loaded ${transactions.length} transactions.`;

    const counts = countTransactions(transactions);
    const cy = cytoscape({
        container: getElement('#cy'),
        style: [
            {
                selector: 'node',
                style: {
                    label: 'data(label)',
                    // @ts-expect-error cytoscape's types don't allow mapping shape from data.
                    shape: 'data(shape)',
                },
            },
            {
                selector: 'edge',
                style: {
                    'label': 'data(prettyAmount)',
                    'curve-style': 'bezier',
                    'target-arrow-shape': 'triangle',
                    'text-rotation': 'autorotate',
                },
            },
        ],
    });

    setupForms(counts, query);
    applySearchParams();
    let filter = readFilterForm();
    if (!filter) {
        return;
    }
    setupSelection(cy, counts, () => filter!);
    query(filter);

    function query(newFilter: QueryFilter) {
        filter = newFilter;
        const {summarizedTransactions, labelByAddress} = summarizeTransactions({filter, transactions: transactions!});
        renderSummaryTable(summarizedTransactions, labelByAddress, filter.asset);
        renderGraph(cy, summarizedTransactions, labelByAddress, filter.dangleCount);
    }
}

main();
