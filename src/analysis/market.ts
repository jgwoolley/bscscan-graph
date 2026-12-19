import type { Transaction } from "../schemas";
import { NULL_ADDRESS } from "../utils";
import { bucketize, pickBucketSize } from "./time";

export type TradeKind = 'buy' | 'sell' | 'add' | 'remove' | 'other';

export type Trade = {
    time: number,
    hash: string,
    kind: TradeKind,
    /** Amount of the analysed asset that changed hands with the pool. */
    base: number,
    /** Amount of the quote asset (e.g. WBNB) that changed hands with the pool. */
    quote: number,
    /** quote per 1 base; NaN when one side is zero. */
    price: number,
    trader: string,
};

export type Market = {
    asset: string,
    quoteAsset: string,
    pool: string,
    trades: Trade[],
    /** Prices are quoted per this many base units, picked so the numbers are readable (1, 1K, 1M, 1B, 1T). */
    unit: number,
    unitLabel: string,
};

const sum = (xs: Transaction[]) => xs.reduce((total, tx) => total + tx.ParsedAmount, 0);

function groupByHash(transactions: Transaction[]) {
    const byHash = new Map<string, Transaction[]>();
    for (const tx of transactions) {
        const hash = tx["Transaction Hash"].toLowerCase();
        const legs = byHash.get(hash);
        if (legs) {
            legs.push(tx);
        } else {
            byHash.set(hash, [tx]);
        }
    }
    return byHash;
}

/**
 * Finds the pool the asset trades in: the address that, in the most transactions, is on both an
 * asset leg and a leg of some other asset (the quote). Works for any AMM pair without configuration.
 */
export function detectMarket(transactions: Transaction[], asset: string): Market | undefined {
    const byHash = groupByHash(transactions);
    const votes = new Map<string, number>();
    for (const legs of byHash.values()) {
        const assetLegs = legs.filter(tx => tx.Asset === asset);
        if (assetLegs.length === 0) {
            continue;
        }
        const assetAddresses = new Set(assetLegs.flatMap(tx => [tx.From, tx.To]));
        const seen = new Set<string>();
        for (const tx of legs) {
            if (tx.Asset === asset) {
                continue;
            }
            for (const address of [tx.From, tx.To]) {
                if (assetAddresses.has(address) && address !== NULL_ADDRESS) {
                    seen.add(`${address}\t${tx.Asset}`);
                }
            }
        }
        for (const key of seen) {
            votes.set(key, (votes.get(key) ?? 0) + 1);
        }
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < 2) {
        return undefined;
    }
    const [pool, quoteAsset] = best[0].split('\t');

    const trades: Trade[] = [];
    for (const [hash, legs] of byHash) {
        const base = legs.filter(tx => tx.Asset === asset && (tx.From === pool || tx.To === pool));
        const quote = legs.filter(tx => tx.Asset === quoteAsset && (tx.From === pool || tx.To === pool));
        if (base.length === 0 || quote.length === 0) {
            continue;
        }
        const baseIn = sum(base.filter(tx => tx.To === pool));
        const baseOut = sum(base.filter(tx => tx.From === pool));
        const quoteIn = sum(quote.filter(tx => tx.To === pool));
        const quoteOut = sum(quote.filter(tx => tx.From === pool));
        let kind: TradeKind = 'other';
        if (baseIn > 0 && quoteIn > 0 && baseOut === 0 && quoteOut === 0) {
            kind = 'add';
        } else if (baseOut > 0 && quoteOut > 0 && baseIn === 0 && quoteIn === 0) {
            kind = 'remove';
        } else if (baseOut > 0 && quoteIn > 0) {
            kind = 'buy';
        } else if (baseIn > 0 && quoteOut > 0) {
            kind = 'sell';
        }
        const baseAmount = Math.abs(baseOut - baseIn);
        const quoteAmount = Math.abs(quoteIn - quoteOut);
        // The pool's counterparty on the asset side; routers appear as both sender and receiver within one transaction.
        const assetLegs = legs.filter(tx => tx.Asset === asset);
        const froms = new Set(assetLegs.map(tx => tx.From));
        const tos = new Set(assetLegs.map(tx => tx.To));
        const candidates = [...new Set(assetLegs.flatMap(tx => [tx.From, tx.To]))].filter(a => a !== pool && a !== NULL_ADDRESS && !(froms.has(a) && tos.has(a)));
        trades.push({
            time: legs[0]["Date Time (UTC)"].getTime(),
            hash,
            kind,
            base: baseAmount,
            quote: quoteAmount,
            price: baseAmount > 0 && quoteAmount > 0 ? quoteAmount / baseAmount : NaN,
            trader: candidates[0] ?? assetLegs.map(tx => tx.From === pool ? tx.To : tx.From)[0],
        });
    }
    trades.sort((a, b) => a.time - b.time);

    const prices = trades.filter(t => (t.kind === 'buy' || t.kind === 'sell') && Number.isFinite(t.price)).map(t => t.price).sort((a, b) => a - b);
    const median = prices[Math.floor(prices.length / 2)] ?? 1;
    const units: [number, string][] = [[1, '1'], [1e3, '1K'], [1e6, '1M'], [1e9, '1B'], [1e12, '1T']];
    const [unit, unitLabel] = units.find(([u]) => median * u >= 1) ?? units[units.length - 1];

    return { asset, quoteAsset, pool, trades, unit, unitLabel };
}

export type PricePoint = { start: number, end: number, price: number, buys: number, sells: number, trades: number, high: number, low: number };

/** Volume-weighted price and buy/sell volume (in the quote asset) per time bucket. */
export function priceSeries(market: Market, start: number, end: number, maxBuckets = 80): { points: PricePoint[], bucketSize: number } {
    const bucketSize = pickBucketSize(end - start, maxBuckets);
    const swaps = market.trades.filter(t => (t.kind === 'buy' || t.kind === 'sell') && t.time >= start && t.time <= end);
    const points: PricePoint[] = [];
    let last = NaN;
    for (const bucket of bucketize(swaps, t => t.time, start, end, bucketSize)) {
        const priced = bucket.items.filter(t => Number.isFinite(t.price));
        const base = priced.reduce((s, t) => s + t.base, 0);
        const quote = priced.reduce((s, t) => s + t.quote, 0);
        if (base > 0) {
            last = quote / base;
        }
        points.push({
            start: bucket.start,
            end: bucket.end,
            price: last,
            buys: bucket.items.filter(t => t.kind === 'buy').reduce((s, t) => s + t.quote, 0),
            sells: bucket.items.filter(t => t.kind === 'sell').reduce((s, t) => s + t.quote, 0),
            trades: bucket.items.length,
            high: priced.length ? Math.max(...priced.map(t => t.price)) : NaN,
            low: priced.length ? Math.min(...priced.map(t => t.price)) : NaN,
        });
    }
    return { points, bucketSize };
}

/** Headline figures for the window. */
export function marketSummary(market: Market, start: number, end: number) {
    const inWindow = market.trades.filter(t => t.time >= start && t.time <= end);
    const swaps = inWindow.filter(t => (t.kind === 'buy' || t.kind === 'sell') && Number.isFinite(t.price));
    const first = swaps[0];
    const last = swaps[swaps.length - 1];
    const peak = swaps.reduce<Trade | undefined>((best, t) => (!best || t.price > best.price ? t : best), undefined);
    return {
        swaps: swaps.length,
        traders: new Set(swaps.map(t => t.trader)).size,
        firstPrice: first?.price ?? NaN,
        lastPrice: last?.price ?? NaN,
        peakPrice: peak?.price ?? NaN,
        peakTime: peak?.time,
        buyVolume: inWindow.filter(t => t.kind === 'buy').reduce((s, t) => s + t.quote, 0),
        sellVolume: inWindow.filter(t => t.kind === 'sell').reduce((s, t) => s + t.quote, 0),
        liquidityAdded: inWindow.filter(t => t.kind === 'add').reduce((s, t) => s + t.quote, 0),
        liquidityRemoved: inWindow.filter(t => t.kind === 'remove').reduce((s, t) => s + t.quote, 0),
    };
}

/**
 * The quote asset held by the pool over time, from every loaded transfer touching the pool (not just the
 * window), so it is an absolute balance when the data covers the pool from its creation.
 */
export function poolBalanceSeries(allTransactions: Transaction[], market: Market) {
    const legs = allTransactions
        .filter(tx => tx.Asset === market.quoteAsset && (tx.From === market.pool || tx.To === market.pool))
        .sort((a, b) => a["Date Time (UTC)"].getTime() - b["Date Time (UTC)"].getTime());
    let balance = 0;
    return legs.map(tx => {
        balance += tx.To === market.pool ? tx.ParsedAmount : -tx.ParsedAmount;
        return { time: tx["Date Time (UTC)"].getTime(), balance };
    });
}

/** Net quote flow per trader over the window: positive took quote out of the pool, negative put it in. */
export function traderFlows(market: Market, start: number, end: number) {
    const flows = new Map<string, { address: string, quoteIn: number, quoteOut: number, baseIn: number, baseOut: number, trades: number }>();
    for (const t of market.trades) {
        if (t.time < start || t.time > end) {
            continue;
        }
        let entry = flows.get(t.trader);
        if (!entry) {
            entry = { address: t.trader, quoteIn: 0, quoteOut: 0, baseIn: 0, baseOut: 0, trades: 0 };
            flows.set(t.trader, entry);
        }
        entry.trades++;
        if (t.kind === 'buy' || t.kind === 'add') {
            entry.quoteIn += t.quote; // paid into the pool
        }
        if (t.kind === 'sell' || t.kind === 'remove') {
            entry.quoteOut += t.quote; // taken out of the pool
        }
        if (t.kind === 'buy' || t.kind === 'remove') {
            entry.baseIn += t.base;
        }
        if (t.kind === 'sell' || t.kind === 'add') {
            entry.baseOut += t.base;
        }
    }
    return [...flows.values()].sort((a, b) => (b.quoteOut - b.quoteIn) - (a.quoteOut - a.quoteIn));
}
