import { DAY, HOUR, MINUTE, bucketize, formatDuration, pickBucketSize } from "../analysis/time";
import type { Store } from "../app/store";
import type { QueryFilter, Transaction } from "../schemas";
import { filterByAsset } from "../summarizeTransactions";
import { parseUtcDate, toDateTimeLocalValue } from "../utils";
import { timeHistogram } from "./charts";
import { debounce, el } from "./dom";

type Preset = { id: string, label: string, range: (first: number, last: number) => [number, number] };

const PRESETS: Preset[] = [
    { id: 'all', label: 'All data', range: (first, last) => [first, last] },
    { id: 'h1', label: 'First hour', range: (first) => [first, first + HOUR] },
    { id: 'h6', label: 'First 6 hours', range: (first) => [first, first + 6 * HOUR] },
    { id: 'd1', label: 'First 24 hours', range: (first) => [first, first + DAY] },
    { id: 'd3', label: 'First 3 days', range: (first) => [first, first + 3 * DAY] },
    { id: 'd7', label: 'First week', range: (first) => [first, first + 7 * DAY] },
    { id: 'last1', label: 'Last 24 hours', range: (_, last) => [last - DAY, last] },
    { id: 'custom', label: 'Custom', range: (first, last) => [first, last] },
];

/** First and last transaction time of an asset ("" = all), rounded outwards to whole minutes. */
export function assetTimeRange(transactions: Transaction[], asset: string): [number, number] | undefined {
    const times = filterByAsset(transactions, asset).map(tx => tx["Date Time (UTC)"].getTime());
    if (times.length === 0) {
        return undefined;
    }
    return [Math.floor(Math.min(...times) / MINUTE) * MINUTE, Math.ceil(Math.max(...times) / MINUTE) * MINUTE - 1];
}

/**
 * The filter bar: asset, time window (presets, exact times and a draggable activity histogram),
 * and the two graph readability controls. Every change applies immediately.
 */
export function createFilters(store: Store, root: HTMLElement) {
    const assetSelect = el('select', { id: 'f-asset' });
    const presetSelect = el('select', { id: 'f-preset' }, ...PRESETS.map(p => el('option', { value: p.id }, p.label)));
    const startInput = el('input', { id: 'f-start', type: 'datetime-local', step: '60' });
    const endInput = el('input', { id: 'f-end', type: 'datetime-local', step: '60' });
    const countInput = el('input', { id: 'f-count', type: 'number', min: '0', value: '0' });
    const dangleInput = el('input', { id: 'f-dangle', type: 'number', min: '0', value: '2' });
    const summary = el('span.filter-summary');
    const resetButton = el('button.quiet', { type: 'button' }, 'Reset');
    const histogramHost = el('div');

    const field = (label: string, input: HTMLElement) => el('label.field', el('span', label), input);
    root.append(
        el('div.filter-row',
            field('Asset', assetSelect),
            field('Time window', presetSelect),
            field('From (UTC)', startInput),
            field('To (UTC)', endInput),
            el('fieldset.filter-group', el('legend', 'Graph only'),
                field('Top N edges per asset', countInput),
                field('Min edges per wallet', dangleInput)),
            resetButton,
            summary,
        ),
        histogramHost,
    );

    let histogram: ReturnType<typeof timeHistogram> | undefined;
    let histogramKey = '';

    const current = () => store.state.filter;

    const commit = (patch: Partial<QueryFilter>) => {
        const filter = current();
        if (!filter) {
            return;
        }
        store.update('filter', { ...filter, ...patch });
    };

    const readTimes = () => {
        const start = parseUtcDate(startInput.value);
        const end = parseUtcDate(endInput.value);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
            return;
        }
        commit({ start, end: new Date(end.getTime() + 59_999) }); // the "to" minute is inclusive
    };

    assetSelect.addEventListener('change', () => {
        const range = assetTimeRange(store.state.dataset.transactions, assetSelect.value);
        commit(range ? { asset: assetSelect.value, start: new Date(range[0]), end: new Date(range[1]) } : { asset: assetSelect.value });
    });
    presetSelect.addEventListener('change', () => {
        const preset = PRESETS.find(p => p.id === presetSelect.value);
        const range = assetTimeRange(store.state.dataset.transactions, current()?.asset ?? '');
        if (!preset || !range || preset.id === 'custom') {
            return;
        }
        const [start, end] = preset.range(range[0], range[1]);
        commit({ start: new Date(Math.max(start, range[0])), end: new Date(Math.min(end, range[1])) });
    });
    startInput.addEventListener('change', readTimes);
    endInput.addEventListener('change', readTimes);
    const numbers = debounce(() => commit({ count: Math.max(0, Number(countInput.value) || 0), dangleCount: Math.max(0, Number(dangleInput.value) || 0) }), 200);
    countInput.addEventListener('input', numbers);
    dangleInput.addEventListener('input', numbers);
    resetButton.addEventListener('click', () => {
        const range = assetTimeRange(store.state.dataset.transactions, current()?.asset ?? '');
        if (range) {
            commit({ start: new Date(range[0]), end: new Date(range[1]), count: 0, dangleCount: 2 });
        }
    });

    const syncAssets = () => {
        const { transactions, assetOrder } = store.state.dataset;
        const counts = new Map<string, number>();
        for (const tx of transactions) {
            counts.set(tx.Asset, (counts.get(tx.Asset) ?? 0) + 1);
        }
        assetSelect.replaceChildren(
            el('option', { value: '' }, `All assets (${transactions.length})`),
            ...assetOrder.map(asset => el('option', { value: asset }, `${asset} (${counts.get(asset) ?? 0})`)),
        );
    };

    const syncHistogram = (filter: QueryFilter) => {
        const transactions = filterByAsset(store.state.dataset.transactions, filter.asset);
        const range = assetTimeRange(store.state.dataset.transactions, filter.asset);
        if (!range) {
            histogramHost.replaceChildren();
            histogram = undefined;
            histogramKey = '';
            return;
        }
        const key = `${filter.asset}\t${transactions.length}\t${range.join()}`;
        if (key !== histogramKey) {
            histogramKey = key;
            const bucketSize = pickBucketSize(range[1] - range[0], 140);
            const buckets = bucketize(transactions, tx => tx["Date Time (UTC)"].getTime(), range[0], range[1], bucketSize)
                .map(b => ({ start: b.start, end: b.end, count: b.items.length }));
            histogram = timeHistogram({
                buckets,
                bucketSize,
                unit: 'transfers',
                selection: [filter.start.getTime(), filter.end.getTime()],
                onSelect: (selection) => {
                    if (selection) {
                        commit({ start: new Date(Math.max(selection[0], range[0])), end: new Date(Math.min(selection[1], range[1])) });
                    } else {
                        commit({ start: new Date(range[0]), end: new Date(range[1]) });
                    }
                },
            });
            histogramHost.replaceChildren(histogram.element);
        } else {
            histogram?.setSelection([filter.start.getTime(), filter.end.getTime()]);
        }
    };

    const syncForm = () => {
        const filter = current();
        if (!filter) {
            root.hidden = true;
            return;
        }
        root.hidden = false;
        assetSelect.value = filter.asset;
        startInput.value = toDateTimeLocalValue(filter.start);
        endInput.value = toDateTimeLocalValue(filter.end);
        if (document.activeElement !== countInput) {
            countInput.value = String(filter.count);
        }
        if (document.activeElement !== dangleInput) {
            dangleInput.value = String(filter.dangleCount);
        }
        const range = assetTimeRange(store.state.dataset.transactions, filter.asset);
        const matching = range && PRESETS.find(p => {
            const [s, e] = p.range(range[0], range[1]);
            return p.id !== 'custom' && Math.max(s, range[0]) === filter.start.getTime() && Math.min(e, range[1]) === filter.end.getTime();
        });
        presetSelect.value = matching?.id ?? 'custom';
        const inWindow = filterByAsset(store.state.dataset.transactions, filter.asset)
            .filter(tx => tx["Date Time (UTC)"] >= filter.start && tx["Date Time (UTC)"] <= filter.end).length;
        summary.textContent = `${inWindow.toLocaleString()} transfers in ${formatDuration(filter.end.getTime() - filter.start.getTime())}`;
        syncHistogram(filter);
    };

    store.subscribe((changes) => {
        if (changes.has('dataset')) {
            syncAssets();
        }
        if (changes.has('dataset') || changes.has('filter')) {
            syncForm();
        }
    });
    syncAssets();
    syncForm();
}
