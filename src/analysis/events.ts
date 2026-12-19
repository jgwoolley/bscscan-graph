import type { Transaction } from "../schemas";
import { NULL_ADDRESS } from "../utils";
import type { Market } from "./market";

export type EventType = 'mint' | 'burn' | 'liquidity-add' | 'liquidity-remove' | 'transfer' | 'largest';

export type TokenEvent = {
    time: number,
    hash: string,
    type: EventType,
    from: string,
    to: string,
    asset: string,
    amount: number,
    lowerBound: boolean,
    /** For liquidity events: the quote asset moved alongside. */
    quoteAmount?: number,
    quoteAsset?: string,
};

export const EVENT_TYPES: { type: EventType, label: string, description: string }[] = [
    { type: 'mint', label: 'Mint', description: 'Tokens created: sent from the null address' },
    { type: 'burn', label: 'Burn', description: 'Tokens destroyed: sent to the null address' },
    { type: 'liquidity-add', label: 'Liquidity added', description: 'Tokens and quote asset deposited into the pool' },
    { type: 'liquidity-remove', label: 'Liquidity removed', description: 'Tokens and quote asset withdrawn from the pool' },
    { type: 'transfer', label: 'Direct transfer', description: 'A plain transfer between two wallets, not a trade' },
    { type: 'largest', label: 'Largest transfers', description: 'The biggest transfers in the window not covered above' },
];

/**
 * The notable moments in a window: creation and destruction of tokens, liquidity going in and out,
 * wallet-to-wallet transfers that bypass the pool, and the biggest transfers.
 */
export function findEvents(transactions: Transaction[], market: Market | undefined, largestCount = 15): TokenEvent[] {
    const events: TokenEvent[] = [];
    const covered = new Set<Transaction>();
    const liquidityByHash = new Map(market?.trades.filter(t => t.kind === 'add' || t.kind === 'remove').map(t => [t.hash, t]) ?? []);
    const liquidityDone = new Set<string>();

    for (const tx of transactions) {
        const time = tx["Date Time (UTC)"].getTime();
        const hash = tx["Transaction Hash"].toLowerCase();
        const base = { time, hash, from: tx.From, to: tx.To, asset: tx.Asset, amount: tx.ParsedAmount, lowerBound: tx.AmountIsLowerBound };
        const liquidity = liquidityByHash.get(hash);
        if (liquidity && tx.Asset === market?.asset && (tx.From === market.pool || tx.To === market.pool)) {
            covered.add(tx);
            if (!liquidityDone.has(hash)) {
                liquidityDone.add(hash);
                events.push({ ...base, type: liquidity.kind === 'add' ? 'liquidity-add' : 'liquidity-remove', amount: liquidity.base, quoteAmount: liquidity.quote, quoteAsset: market.quoteAsset, from: liquidity.kind === 'add' ? liquidity.trader : market.pool, to: liquidity.kind === 'add' ? market.pool : liquidity.trader });
            }
        } else if (tx.From === NULL_ADDRESS) {
            covered.add(tx);
            events.push({ ...base, type: 'mint' });
        } else if (tx.To === NULL_ADDRESS) {
            covered.add(tx);
            events.push({ ...base, type: 'burn' });
        } else if (tx.Action === 'Transfer' && tx.From !== market?.pool && tx.To !== market?.pool) {
            covered.add(tx);
            events.push({ ...base, type: 'transfer' });
        }
    }

    const largest = transactions
        .filter(tx => !covered.has(tx))
        .sort((a, b) => b.ParsedAmount - a.ParsedAmount)
        .slice(0, largestCount);
    for (const tx of largest) {
        events.push({ time: tx["Date Time (UTC)"].getTime(), hash: tx["Transaction Hash"].toLowerCase(), type: 'largest', from: tx.From, to: tx.To, asset: tx.Asset, amount: tx.ParsedAmount, lowerBound: tx.AmountIsLowerBound });
    }

    return events.sort((a, b) => a.time - b.time || a.hash.localeCompare(b.hash));
}
