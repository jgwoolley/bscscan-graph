import { marketSummary, poolBalanceSeries, priceSeries, traderFlows, type Market } from "../analysis/market";
import { formatDateTime } from "../analysis/time";
import { bscscanTxUrl, type ViewContext, type ViewModule } from "../app/context";
import type { Store } from "../app/store";
import { assetSymbol, createAddressLabel, formatAmount } from "../utils";
import { barChart, lineChart } from "./charts";
import { el, link, render } from "./dom";
import { walletButton } from "./graphView";

function stat(label: string, value: string, delta?: { text: string, tone?: 'good' | 'bad' }) {
    return el('div.stat', el('div.label', label), el('div.value', value), delta ? el(`div.delta${delta.tone ? '.' + delta.tone : ''}`, delta.text) : null);
}

const multiple = (from: number, to: number) => {
    if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0) {
        return undefined;
    }
    const ratio = to / from;
    return ratio >= 1 ? `×${ratio >= 100 ? Math.round(ratio) : ratio.toFixed(1)}` : `−${Math.round((1 - ratio) * 100)}%`;
};

/** Price, volume and liquidity of the selected asset against its quote asset in the pool it trades in. */
export function createMarketView(store: Store): ViewModule {
    const element = el('section.view');

    const renderEmpty = (ctx: ViewContext) => {
        render(element, el('div.card', el('h2', 'Market'), el('p.empty', ctx.filter.asset === ''
            ? 'Select a single asset to see its price, volume and liquidity.'
            : `No pool found for ${ctx.filter.asset}: none of the loaded transactions swap it against another token. Exports that include the pool's transfers (both sides of each swap) are needed.`)));
    };

    const renderMarket = (ctx: ViewContext, market: Market) => {
        const start = ctx.filter.start.getTime();
        const end = ctx.filter.end.getTime();
        const base = assetSymbol(market.asset);
        const quote = assetSymbol(market.quoteAsset);
        const priceLabel = `${quote} per ${market.unitLabel} ${base}`;
        const formatPrice = (p: number) => formatAmount(p * market.unit);
        const summary = marketSummary(market, start, end);
        const { points, bucketSize } = priceSeries(market, start, end);

        const balances = poolBalanceSeries(ctx.all, market);
        const before = balances.filter(b => b.time < start);
        const inWindow = balances.filter(b => b.time >= start && b.time <= end);
        const balancePoints = [...(before.length ? [{ time: start, balance: before[before.length - 1].balance }] : []), ...inWindow];
        const balanceNow = balancePoints.length ? balancePoints[balancePoints.length - 1].balance : NaN;
        const coversCreation = balances.length > 0 && ctx.all.some(tx => tx.Asset === market.asset && tx.From === '0x0000000000000000000000000000000000000000');

        const flows = traderFlows(market, start, end);
        const liquidity = market.trades.filter(t => (t.kind === 'add' || t.kind === 'remove') && t.time >= start && t.time <= end);
        const label = (address: string) => ctx.labels.get(address) ?? createAddressLabel(address);

        render(element,
            el('div.card',
                el('div.card-head', el('h2', `${base} / ${quote}`), el('span.secondary', `pool ${createAddressLabel(market.pool)} · ${summary.swaps} swaps by ${summary.traders} wallets in the window`)),
                el('div.stats',
                    stat('First price in window', formatPrice(summary.firstPrice), { text: priceLabel }),
                    stat('Peak', formatPrice(summary.peakPrice), { text: `${multiple(summary.firstPrice, summary.peakPrice) ?? ''} ${summary.peakTime ? formatDateTime(summary.peakTime) : ''}`.trim(), tone: 'good' }),
                    stat('Last price in window', formatPrice(summary.lastPrice), (() => { const m = multiple(summary.firstPrice, summary.lastPrice); return m ? { text: `${m} vs first`, tone: summary.lastPrice >= summary.firstPrice ? 'good' : 'bad' } : undefined; })()),
                    stat(`Bought (${quote} into pool)`, formatAmount(summary.buyVolume)),
                    stat(`Sold (${quote} out of pool)`, formatAmount(summary.sellVolume)),
                    stat(`Liquidity added / removed (${quote})`, `${formatAmount(summary.liquidityAdded)} / ${formatAmount(summary.liquidityRemoved)}`),
                    stat(`${quote} in pool at window end`, Number.isFinite(balanceNow) ? formatAmount(balanceNow) : '—', { text: coversCreation ? 'from all loaded data' : 'change since first loaded transfer; data may not reach back to the pool\'s creation' }),
                ),
            ),
            el('div.chart-grid',
                el('div.card', lineChart({ title: 'Price', subtitle: `${priceLabel}, volume-weighted per ${formatBucket(bucketSize)}`, points: points.map(p => ({ x: p.start + bucketSize / 2, y: p.price * market.unit })), domain: [start, end], formatY: v => formatAmount(v), yLabel: priceLabel })),
                el('div.card', barChart({ title: 'Volume', subtitle: `${quote} per ${formatBucket(bucketSize)}; buys above the line, sells below`, buckets: points, series: [
                    { name: `Buys (${quote} in)`, className: 's1', direction: 'up', values: points.map(p => p.buys) },
                    { name: `Sells (${quote} out)`, className: 's2', direction: 'down', values: points.map(p => p.sells) },
                ], formatY: v => formatAmount(v) })),
                el('div.card', lineChart({ title: `${quote} held by the pool`, subtitle: coversCreation ? 'cumulative from the pool\'s first transfer' : 'cumulative from the first loaded transfer', points: balancePoints.map(b => ({ x: b.time, y: b.balance })), domain: [start, end], formatY: v => formatAmount(v), yLabel: `${quote} in pool`, className: 's3' })),
            ),
            el('div.card',
                el('h3', 'Liquidity events'),
                liquidity.length === 0 ? el('p.empty', 'None in the window') : el('div.table-scroll', el('table.data-table',
                    el('thead', el('tr', el('th', 'Time (UTC)'), el('th', 'Event'), el('th', 'Wallet'), el('th.num', base), el('th.num', quote), el('th'))),
                    el('tbody', ...liquidity.map(t => el('tr',
                        el('td.nowrap', formatDateTime(t.time)),
                        el('td', el(`span.badge.${t.kind === 'add' ? 'liquidity-add' : 'liquidity-remove'}`, t.kind === 'add' ? 'Added' : 'Removed')),
                        el('td', walletButton(t.trader, label(t.trader), store, true)),
                        el('td.num', formatAmount(t.base)),
                        el('td.num', formatAmount(t.quote)),
                        el('td', link(bscscanTxUrl(t.hash), 'tx ↗')),
                    ))),
                )),
            ),
            el('div.card',
                el('div.card-head', el('h3', `Who took ${quote} out, who put it in`), el('span.secondary', 'net of swaps and liquidity in the window; positive = took out of the pool')),
                el('div.table-scroll', simpleTableWithButtons(flows.slice(0, 15), flows.slice(-15).reverse())),
            ),
        );

        function simpleTableWithButtons(top: typeof flows, bottom: typeof flows) {
            const row = (f: typeof flows[number]) => el('tr',
                el('td', walletButton(f.address, label(f.address), store, true)),
                el('td.num', formatAmount(f.quoteOut - f.quoteIn)),
                el('td.num', formatAmount(f.quoteIn)),
                el('td.num', formatAmount(f.quoteOut)),
                el('td.num', formatAmount(f.baseIn - f.baseOut)),
                el('td.num', String(f.trades)),
            );
            const head = el('tr', el('th', 'Wallet'), el('th.num', `Net ${quote}`), el('th.num', `${quote} paid in`), el('th.num', `${quote} taken out`), el('th.num', `${base} kept`), el('th.num', 'Trades'));
            const bottomOnly = bottom.filter(f => !top.includes(f));
            return el('table.data-table', el('thead', head), el('tbody', ...top.map(row), ...(bottomOnly.length ? [el('tr', el('td', { colspan: '6' }, el('span.muted', '…'))), ...bottomOnly.map(row)] : [])));
        }
    };

    return {
        element,
        render(ctx) {
            if (ctx.market) {
                renderMarket(ctx, ctx.market);
            } else {
                renderEmpty(ctx);
            }
        },
    };
}

function formatBucket(ms: number) {
    const minutes = ms / 60_000;
    if (minutes < 60) {
        return `${minutes} min`;
    }
    const hours = minutes / 60;
    if (hours < 24) {
        return `${hours} h`;
    }
    return `${hours / 24} d`;
}
