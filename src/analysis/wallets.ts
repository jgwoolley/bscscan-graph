import type { Transaction } from "../schemas";

export type WalletAssetStats = {
    address: string,
    asset: string,
    amountIn: number,
    amountOut: number,
    net: number,
    transfers: number,
    firstSeen: number,
    lastSeen: number,
    /** A summed transfer only had a lower bound ("> 999 T"), so the real total is larger. */
    inLowerBound: boolean,
    outLowerBound: boolean,
};

/** In, out and net per wallet and asset. Amounts of different assets are never added together. */
export function walletStats(transactions: Transaction[]): WalletAssetStats[] {
    const stats = new Map<string, WalletAssetStats>();
    const get = (address: string, asset: string) => {
        const key = `${address}\t${asset}`;
        let entry = stats.get(key);
        if (!entry) {
            entry = { address, asset, amountIn: 0, amountOut: 0, net: 0, transfers: 0, firstSeen: Infinity, lastSeen: -Infinity, inLowerBound: false, outLowerBound: false };
            stats.set(key, entry);
        }
        return entry;
    };
    for (const tx of transactions) {
        const time = tx["Date Time (UTC)"].getTime();
        const out = get(tx.From, tx.Asset);
        out.amountOut += tx.ParsedAmount;
        out.outLowerBound ||= tx.AmountIsLowerBound;
        out.transfers++;
        out.firstSeen = Math.min(out.firstSeen, time);
        out.lastSeen = Math.max(out.lastSeen, time);
        const into = get(tx.To, tx.Asset);
        into.amountIn += tx.ParsedAmount;
        into.inLowerBound ||= tx.AmountIsLowerBound;
        if (tx.To !== tx.From) {
            into.transfers++;
        }
        into.firstSeen = Math.min(into.firstSeen, time);
        into.lastSeen = Math.max(into.lastSeen, time);
    }
    for (const entry of stats.values()) {
        entry.net = entry.amountIn - entry.amountOut;
    }
    return [...stats.values()];
}

export type Counterparty = { address: string, asset: string, sent: number, received: number, transfers: number };

/** Who a wallet exchanged tokens with, largest total first. */
export function counterparties(transactions: Transaction[], address: string): Counterparty[] {
    const byKey = new Map<string, Counterparty>();
    for (const tx of transactions) {
        if (tx.From !== address && tx.To !== address) {
            continue;
        }
        const other = tx.From === address ? tx.To : tx.From;
        const key = `${other}\t${tx.Asset}`;
        let entry = byKey.get(key);
        if (!entry) {
            entry = { address: other, asset: tx.Asset, sent: 0, received: 0, transfers: 0 };
            byKey.set(key, entry);
        }
        if (tx.From === address) {
            entry.sent += tx.ParsedAmount;
        } else {
            entry.received += tx.ParsedAmount;
        }
        entry.transfers++;
    }
    return [...byKey.values()].sort((a, b) => (b.sent + b.received) - (a.sent + a.received));
}

/** The best label seen for each address: a name tag when the exports had one. */
export function labelsByAddress(transactions: Transaction[]) {
    const labels = new Map<string, string>();
    for (const tx of transactions) {
        if (!labels.has(tx.From) || tx.From_NameTag !== '') {
            labels.set(tx.From, tx.From_Label);
        }
        if (!labels.has(tx.To) || tx.To_NameTag !== '') {
            labels.set(tx.To, tx.To_Label);
        }
    }
    return labels;
}

/** Transfers between two wallets, either direction, newest last. */
export function transfersBetween(transactions: Transaction[], a: string, b: string, asset?: string) {
    return transactions
        .filter(tx => (asset === undefined || tx.Asset === asset) && ((tx.From === a && tx.To === b) || (tx.From === b && tx.To === a)))
        .sort((x, y) => x["Date Time (UTC)"].getTime() - y["Date Time (UTC)"].getTime());
}
