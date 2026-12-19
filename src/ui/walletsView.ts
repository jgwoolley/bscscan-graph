import { walletStats, type WalletAssetStats } from "../analysis/wallets";
import { formatDateTime } from "../analysis/time";
import type { ViewContext, ViewModule } from "../app/context";
import type { Store } from "../app/store";
import { assetSymbol, createAddressLabel, formatAmount } from "../utils";
import { button, el, render } from "./dom";
import { walletButton } from "./graphView";

type Column = { key: keyof WalletAssetStats | 'label', label: string, numeric?: boolean };

const COLUMNS: Column[] = [
    { key: 'label', label: 'Wallet' },
    { key: 'asset', label: 'Asset' },
    { key: 'amountIn', label: 'In', numeric: true },
    { key: 'amountOut', label: 'Out', numeric: true },
    { key: 'net', label: 'Net', numeric: true },
    { key: 'transfers', label: 'Transfers', numeric: true },
    { key: 'firstSeen', label: 'First', numeric: true },
    { key: 'lastSeen', label: 'Last', numeric: true },
];

const PAGE_SIZES = [10, 25, 50, 100];

/** Every wallet in the window with what it received, sent and kept, per asset. Sortable, searchable, paged. */
export function createWalletsView(store: Store): ViewModule {
    const search = el('input', { type: 'search', placeholder: 'Filter by address or name', 'aria-label': 'Filter wallets' });
    const pageSize = el('select', ...PAGE_SIZES.map(n => el('option', { value: String(n) }, `${n} per page`)));
    pageSize.value = '25';
    const info = el('span');
    const prev = button('Previous', () => { page--; draw(); }, 'quiet');
    const next = button('Next', () => { page++; draw(); }, 'quiet');
    const tableHost = el('div.table-scroll');
    const element = el('section.view',
        el('div.card',
            el('div.card-head', el('h2', 'Wallets'), el('span.spacer'), search, pageSize),
            tableHost,
            el('div.pager', prev, info, el('span.spacer'), next),
        ),
    );

    let ctx: ViewContext | undefined;
    let rows: (WalletAssetStats & { label: string })[] = [];
    let sortKey: Column['key'] = 'net';
    let sortDesc = true;
    let page = 0;

    search.addEventListener('input', () => { page = 0; draw(); });
    pageSize.addEventListener('change', () => { page = 0; draw(); });

    const draw = () => {
        if (!ctx) {
            return;
        }
        const query = search.value.trim().toLowerCase();
        const filtered = query ? rows.filter(r => r.address.includes(query) || r.label.toLowerCase().includes(query)) : rows;
        const sorted = [...filtered].sort((a, b) => {
            const x = a[sortKey];
            const y = b[sortKey];
            const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
            return sortDesc ? -cmp : cmp;
        });
        const size = Number(pageSize.value);
        const pages = Math.max(1, Math.ceil(sorted.length / size));
        page = Math.min(Math.max(0, page), pages - 1);
        const slice = sorted.slice(page * size, (page + 1) * size);
        const singleAsset = ctx.filter.asset !== '';
        const columns = COLUMNS.filter(c => !(singleAsset && c.key === 'asset'));
        const selected = store.state.selection?.kind === 'wallet' ? store.state.selection.address : undefined;

        render(tableHost, el('table.data-table',
            el('thead', el('tr', ...columns.map(c => el(`th.sortable${c.numeric ? '.num' : ''}`, {
                onclick: () => {
                    if (sortKey === c.key) {
                        sortDesc = !sortDesc;
                    } else {
                        sortKey = c.key;
                        sortDesc = c.numeric ?? false;
                    }
                    draw();
                },
            }, c.label, sortKey === c.key ? el('span.sort', sortDesc ? ' ▼' : ' ▲') : null)), el('th'))),
            el('tbody', ...slice.map(r => el(`tr${r.address === selected ? '.selected' : ''}`,
                el('td', walletButton(r.address, r.label, store)),
                singleAsset ? null : el('td', assetSymbol(r.asset)),
                el('td.num', (r.inLowerBound ? '≥ ' : '') + formatAmount(r.amountIn)),
                el('td.num', (r.outLowerBound ? '≥ ' : '') + formatAmount(r.amountOut)),
                el('td.num', r.inLowerBound || r.outLowerBound ? '?' : formatAmount(r.net)),
                el('td.num', String(r.transfers)),
                el('td.num.nowrap', formatDateTime(r.firstSeen)),
                el('td.num.nowrap', formatDateTime(r.lastSeen)),
                el('td', button('Graph', () => { store.update('selection', { kind: 'wallet', address: r.address }); store.update('view', 'graph'); }, 'quiet')),
            ))),
        ));
        info.textContent = sorted.length === 0 ? 'No wallets' : `${page * size + 1}–${Math.min(sorted.length, (page + 1) * size)} of ${sorted.length} wallet rows`;
        prev.disabled = page === 0;
        next.disabled = page >= pages - 1;
    };

    store.subscribe((changes) => {
        if (changes.has('selection') && ctx) {
            draw();
        }
    });

    return {
        element,
        render(next) {
            ctx = next;
            rows = walletStats(next.window).map(s => ({ ...s, label: next.labels.get(s.address) ?? createAddressLabel(s.address) }));
            page = 0;
            draw();
        },
    };
}
