import type { Row } from "../csvExports";
import type { QueryFilter, Transaction } from "../schemas";

export const VIEWS = ['graph', 'wallets', 'market', 'events', 'data'] as const;
export type View = typeof VIEWS[number];

export type Selection =
    | { kind: 'wallet', address: string }
    | { kind: 'edge', asset: string, from: string, to: string }
    | null;

export type Dataset = {
    bundledRows: Row[],
    uploadedRowsByFile: Map<string, Row[]>,
    transactions: Transaction[],
    /** Only known for assets with a token page export. */
    contractByAsset: Map<string, string>,
    /** Fixed colour slot per asset, by frequency; colour follows the asset, never its rank in a view. */
    assetOrder: string[],
};

export type State = {
    dataset: Dataset,
    filter: QueryFilter | undefined,
    view: View,
    selection: Selection,
};

export type Change = 'dataset' | 'filter' | 'view' | 'selection';
type Listener = (changes: Set<Change>) => void;

/** One plain state object; views subscribe and re-render on the changes they care about. */
export function createStore() {
    const state: State = {
        dataset: { bundledRows: [], uploadedRowsByFile: new Map(), transactions: [], contractByAsset: new Map(), assetOrder: [] },
        filter: undefined,
        view: 'graph',
        selection: null,
    };
    const listeners = new Set<Listener>();
    let pending = new Set<Change>();
    let scheduled = false;

    const notify = () => {
        scheduled = false;
        const changes = pending;
        pending = new Set();
        for (const listener of listeners) {
            listener(changes);
        }
    };

    return {
        state,
        subscribe(listener: Listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        /** Applies a change and notifies subscribers once per tick, with everything that changed. */
        update<K extends Change>(change: K, value: State[K]) {
            (state as Record<K, State[K]>)[change] = value;
            pending.add(change);
            if (!scheduled) {
                scheduled = true;
                queueMicrotask(notify);
            }
        },
    };
}

export type Store = ReturnType<typeof createStore>;
