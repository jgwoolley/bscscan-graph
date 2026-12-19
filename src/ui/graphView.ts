import cytoscape from "cytoscape";
import { counterparties, transfersBetween, walletStats } from "../analysis/wallets";
import { formatDateTime } from "../analysis/time";
import { bscscanAddressUrl, type ViewContext, type ViewModule } from "../app/context";
import type { Selection, Store } from "../app/store";
import { summarizeTransactions } from "../summarizeTransactions";
import { assetSymbol, createAddressLabel, formatAmount, toDateTimeLocalValue } from "../utils";
import { button, el, link, render } from "./dom";
import { simpleTable } from "./charts";

const MIN_EDGE_WIDTH = 0.75;
const MAX_EDGE_WIDTH = 12;

/** The colour slot of an asset: fixed by the dataset's asset order; past 8 everything is "Other" gray. */
export function assetSlot(assetOrder: string[], asset: string) {
    const index = assetOrder.indexOf(asset);
    return index >= 0 && index < 8 ? index + 1 : 0;
}

function cssVar(name: string) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function walletButton(address: string, label: string, store: Store, switchView = false) {
    const named = label !== createAddressLabel(address);
    return el(`button.link.wallet${named ? '.named' : ''}`, {
        type: 'button',
        title: address,
        onclick: () => {
            store.update('selection', { kind: 'wallet', address });
            if (switchView) {
                store.update('view', 'graph');
            }
        },
    }, label);
}

export { walletButton };

export function createGraphView(store: Store): ViewModule {
    const cyHost = el('div', { id: 'cy' });
    const toolbarInfo = el('span');
    const legend = el('ul.legend');
    const fitButton = button('Fit', () => cy.fit(undefined, 30), 'quiet');
    const layoutButton = button('Re-layout', () => runLayout(), 'quiet');
    const hidePoolInput = el('input', { type: 'checkbox' });
    const hidePoolLabel = el('label.nowrap', hidePoolInput, ' Hide the pool');
    hidePoolInput.addEventListener('change', () => { if (ctx) { renderGraph(ctx); } });
    const details = el('div.card.details');
    const element = el('section.view.graph-layout',
        el('div.card.graph-canvas-card',
            el('div.graph-toolbar', toolbarInfo, legend, el('span.spacer'), hidePoolLabel, fitButton, layoutButton),
            cyHost),
        details,
    );

    const cy = cytoscape({
        container: cyHost,
        layout: { name: 'preset' }, // no layout at start: the canvas is still hidden and has no size
        style: [{ selector: 'node', style: { label: 'data(label)' } }], // replaced per render: colours come from CSS variables, which cytoscape can't read itself
    });

    let ctx: ViewContext | undefined;
    let applyingSelection = false;

    const applyStyle = () => {
        cy.style([
            { selector: 'node', style: {
                'background-color': cssVar('--baseline'),
                'border-width': 1,
                'border-color': cssVar('--muted'),
                'label': 'data(label)',
                'color': cssVar('--text-2'),
                'font-size': 11,
                'font-family': 'system-ui, sans-serif',
                'text-valign': 'bottom',
                'text-margin-y': 4,
                'width': 'data(size)',
                'height': 'data(size)',
                'text-background-color': cssVar('--surface'),
                'text-background-opacity': 0.8,
                'text-background-padding': '2px',
                'text-background-shape': 'roundrectangle',
            } },
            { selector: 'node:selected', style: { 'background-color': cssVar('--accent'), 'border-color': cssVar('--accent'), 'color': cssVar('--text') } },
            { selector: 'node.neighbor', style: { 'border-color': cssVar('--accent'), 'border-width': 2 } },
            { selector: 'edge', style: {
                'width': 'data(width)',
                'line-color': 'data(color)',
                'target-arrow-color': 'data(color)',
                'target-arrow-shape': 'triangle',
                'curve-style': 'bezier',
                'arrow-scale': 0.8,
                'opacity': 0.75,
                'label': 'data(prettyAmount)',
                'font-size': 9,
                'font-family': 'system-ui, sans-serif',
                'color': cssVar('--text-2'),
                'text-rotation': 'autorotate',
                'text-background-color': cssVar('--surface'),
                'text-background-opacity': 0.8,
                'text-background-padding': '1px',
            } },
            { selector: 'edge:selected', style: { 'opacity': 1, 'line-color': cssVar('--accent'), 'target-arrow-color': cssVar('--accent'), 'color': cssVar('--text'), 'z-index': 10 } },
            { selector: '.faded', style: { 'opacity': 0.15 } },
        ]);
    };

    const runLayout = () => {
        cy.layout({
            name: 'cose',
            animate: false,
            nodeRepulsion: () => 6_000_000,
            idealEdgeLength: () => 60,
            nodeOverlap: 50,
            gravity: 0.1,
            componentSpacing: 120,
            padding: 30,
        } as cytoscape.LayoutOptions).run();
    };

    cy.on('select', 'node', (evt) => {
        if (!applyingSelection) {
            store.update('selection', { kind: 'wallet', address: evt.target.id() });
        }
    });
    cy.on('select', 'edge', (evt) => {
        if (!applyingSelection) {
            const { source, target, asset } = evt.target.data();
            store.update('selection', { kind: 'edge', asset, from: source, to: target });
        }
    });
    cy.on('unselect', () => {
        if (!applyingSelection && cy.$(':selected').length === 0) {
            store.update('selection', null);
        }
    });

    const highlight = (selection: Selection) => {
        applyingSelection = true;
        cy.elements().removeClass('faded neighbor');
        cy.$(':selected').unselect();
        if (selection?.kind === 'wallet') {
            const node = cy.getElementById(selection.address);
            if (node.nonempty()) {
                node.select();
                const hood = node.closedNeighborhood();
                cy.elements().not(hood).addClass('faded');
                hood.nodes().not(node).addClass('neighbor');
            }
        } else if (selection?.kind === 'edge') {
            const edge = cy.getElementById(`${selection.asset}\t${selection.from}\t${selection.to}`);
            if (edge.nonempty()) {
                edge.select();
                const pair = edge.connectedNodes().union(edge);
                cy.elements().not(pair).addClass('faded');
            }
        }
        applyingSelection = false;
    };

    const renderDetails = (selection: Selection) => {
        if (!ctx) {
            return;
        }
        const { labels, window, filter } = ctx;
        const contract = store.state.dataset.contractByAsset.get(filter.asset);
        if (!selection) {
            const visible = cy.nodes().length;
            render(details,
                el('h3', 'Selection'),
                el('p.secondary', 'Click a wallet or an edge in the graph, or a row in the Wallets, Market or Events views.'),
                el('dl',
                    el('dt', 'Wallets shown'), el('dd', String(visible)),
                    el('dt', 'Edges shown'), el('dd', String(cy.edges().length)),
                ),
                el('p.muted', 'Edge width is relative to the largest edge of the same asset. Scroll to zoom, drag to pan.'),
            );
            return;
        }
        if (selection.kind === 'wallet') {
            const { address } = selection;
            const label = labels.get(address) ?? createAddressLabel(address);
            const stats = walletStats(window.filter(tx => tx.From === address || tx.To === address)).filter(s => s.address === address);
            const parties = counterparties(window, address).slice(0, 8);
            const inGraph = cy.getElementById(address).nonempty();
            render(details,
                el('h3', label),
                el('div.address-row', el('code.mono', address), button('Copy', () => { void navigator.clipboard?.writeText(address); }, 'quiet')),
                el('div.actions',
                    link(bscscanAddressUrl(address, contract), 'BscScan ↗'),
                    inGraph ? button('Centre', () => cy.animate({ center: { eles: cy.getElementById(address) }, zoom: Math.max(cy.zoom(), 1.2), duration: 250 }), 'quiet') : el('span.muted', 'Hidden from the graph by the Graph-only filters'),
                ),
                el('h3', 'In this window'),
                stats.length === 0 ? el('p.muted', 'No transfers in the window.') : simpleTable(['Asset', 'In', 'Out', 'Net', 'Transfers'],
                    stats.sort((a, b) => b.transfers - a.transfers).map(s => [assetSymbol(s.asset), (s.inLowerBound ? '≥ ' : '') + formatAmount(s.amountIn), (s.outLowerBound ? '≥ ' : '') + formatAmount(s.amountOut), s.inLowerBound || s.outLowerBound ? '?' : formatAmount(s.net), String(s.transfers)])),
                stats.length > 0 ? el('p.muted', `First ${formatDateTime(Math.min(...stats.map(s => s.firstSeen)))}, last ${formatDateTime(Math.max(...stats.map(s => s.lastSeen)))}`) : null,
                el('h3', 'Counterparties'),
                el('div.list', parties.length === 0 ? el('p.muted', 'None') : el('table.data-table',
                    el('thead', el('tr', el('th', 'Wallet'), el('th', 'Asset'), el('th.num', 'Received'), el('th.num', 'Sent'))),
                    el('tbody', ...parties.map(p => el('tr',
                        el('td', walletButton(p.address, labels.get(p.address) ?? createAddressLabel(p.address), store)),
                        el('td', assetSymbol(p.asset)),
                        el('td.num', formatAmount(p.received)),
                        el('td.num', formatAmount(p.sent)),
                    ))))),
            );
        } else {
            const { from, to, asset } = selection;
            const transfers = transfersBetween(window, from, to, asset).filter(tx => tx.From === from && tx.To === to);
            const total = transfers.reduce((s, tx) => s + tx.ParsedAmount, 0);
            const params = new URLSearchParams({ txntype: '2', fadd: `${from},${to}`, tadd: `${from},${to}`, age: `${toDateTimeLocalValue(filter.start)}~${toDateTimeLocalValue(filter.end)}` });
            render(details,
                el('h3', `${labels.get(from) ?? createAddressLabel(from)} → ${labels.get(to) ?? createAddressLabel(to)}`),
                el('dl',
                    el('dt', 'Asset'), el('dd', asset),
                    el('dt', 'Total'), el('dd', formatAmount(total, asset)),
                    el('dt', 'Transfers'), el('dd', String(transfers.length)),
                ),
                el('div.actions',
                    walletButton(from, 'Select sender', store),
                    walletButton(to, 'Select receiver', store),
                    link(`https://bscscan.com/advanced-filter?${params}`, 'BscScan ↗'),
                ),
                el('h3', 'Transfers'),
                el('div.list', simpleTable(['Time (UTC)', 'Amount', 'Method'], transfers.slice(0, 200).map(tx => [formatDateTime(tx["Date Time (UTC)"], { seconds: true }), formatAmount(tx.ParsedAmount), tx.Action]))),
            );
        }
    };

    const renderGraph = (next: ViewContext) => {
        ctx = next;
        applyStyle();
        hidePoolLabel.hidden = !next.market;
        const pool = next.market?.pool;
        const transactions = hidePoolInput.checked && pool ? next.window.filter(tx => tx.From !== pool && tx.To !== pool) : next.window;
        const { summarizedTransactions, labelByAddress } = summarizeTransactions({ filter: next.filter, transactions });
        const maxByAsset = new Map<string, number>();
        for (const tx of summarizedTransactions) {
            maxByAsset.set(tx.asset, Math.max(maxByAsset.get(tx.asset) ?? 0, tx.amount));
        }
        const degree = new Map<string, number>();
        for (const tx of summarizedTransactions) {
            degree.set(tx.from_address, (degree.get(tx.from_address) ?? 0) + 1);
            degree.set(tx.to_address, (degree.get(tx.to_address) ?? 0) + 1);
        }
        const { assetOrder } = store.state.dataset;
        const colorOf = (asset: string) => {
            const slot = assetSlot(assetOrder, asset);
            return cssVar(slot ? `--series-${slot}` : '--other');
        };
        const elements: cytoscape.ElementDefinition[] = [];
        const seen = new Set<string>();
        for (const tx of summarizedTransactions) {
            for (const address of [tx.from_address, tx.to_address]) {
                if (!seen.has(address)) {
                    seen.add(address);
                    elements.push({ group: 'nodes', data: { id: address, label: labelByAddress.get(address) ?? createAddressLabel(address), size: 18 + Math.min(22, 3 * Math.sqrt(degree.get(address) ?? 1)) } });
                }
            }
            elements.push({ group: 'edges', data: {
                id: `${tx.asset}\t${tx.from_address}\t${tx.to_address}`,
                source: tx.from_address,
                target: tx.to_address,
                asset: tx.asset,
                amount: tx.amount,
                width: MIN_EDGE_WIDTH + (MAX_EDGE_WIDTH - MIN_EDGE_WIDTH) * Math.max(0, tx.amount) / (maxByAsset.get(tx.asset) || 1),
                color: colorOf(tx.asset),
                prettyAmount: `${tx.lowerBound ? '≥ ' : ''}${formatAmount(tx.amount, tx.asset)}`,
            } });
        }
        cy.elements().remove();
        cy.add(elements);
        if (next.filter.dangleCount !== 0) {
            cy.nodes().filter(node => node.degree(false) < next.filter.dangleCount).remove();
        }
        runLayout();
        toolbarInfo.textContent = `${cy.nodes().length} wallets · ${cy.edges().length} edges`;
        const shownAssets = [...new Set(cy.edges().map(e => e.data('asset') as string))];
        render(legend, ...(shownAssets.length > 1 ? shownAssets.map(asset => {
            const slot = assetSlot(assetOrder, asset);
            return el('li', el(`i.swatch.swatch-line.${slot ? `s${slot}` : 'other'}`), assetSymbol(asset));
        }) : []));
        highlight(store.state.selection);
        renderDetails(store.state.selection);
    };

    store.subscribe((changes) => {
        if (changes.has('selection') && ctx) {
            highlight(store.state.selection);
            renderDetails(store.state.selection);
        }
        if (changes.has('view') && store.state.view === 'graph') {
            // The canvas was display:none while hidden; cytoscape needs a resize once it is visible.
            requestAnimationFrame(() => { cy.resize(); cy.fit(undefined, 30); });
        }
    });

    return { element, render: renderGraph };
}
