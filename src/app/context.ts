import type { Market } from "../analysis/market";
import type { QueryFilter, Transaction } from "../schemas";

/** Everything a view needs for one render, computed once per filter or data change. */
export type ViewContext = {
    /** Every loaded transaction. */
    all: Transaction[],
    /** All assets inside the time window. */
    windowAll: Transaction[],
    /** The selected asset inside the time window (every asset when none is selected). */
    window: Transaction[],
    filter: QueryFilter,
    labels: Map<string, string>,
    /** The pool the selected asset trades in, when one is selected and found. */
    market: Market | undefined,
    version: number,
};

export type ViewModule = {
    element: HTMLElement,
    render: (ctx: ViewContext) => void,
};

export function bscscanAddressUrl(address: string, contract?: string) {
    return contract
        ? `https://bscscan.com/token/${contract}?a=${address}#transactions`
        : `https://bscscan.com/address/${address}#tokentxns`;
}

export function bscscanTxUrl(hash: string) {
    return `https://bscscan.com/tx/${hash}`;
}
