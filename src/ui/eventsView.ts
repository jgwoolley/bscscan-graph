import { EVENT_TYPES, findEvents, type EventType, type TokenEvent } from "../analysis/events";
import { formatDateTime } from "../analysis/time";
import { bscscanTxUrl, type ViewContext, type ViewModule } from "../app/context";
import type { Store } from "../app/store";
import { createAddressLabel, formatAmount } from "../utils";
import { el, link, render } from "./dom";
import { walletButton } from "./graphView";

/** The notable moments in the window, in order: mints, liquidity, direct transfers and the largest transfers. */
export function createEventsView(store: Store): ViewModule {
    const enabled = new Set<EventType>(EVENT_TYPES.map(t => t.type));
    const chips = el('div.chips');
    const list = el('ol.timeline');
    const summary = el('p.secondary');
    const element = el('section.view', el('div.card', el('div.card-head', el('h2', 'Events'), el('span.spacer'), chips), summary, list));

    let ctx: ViewContext | undefined;
    let events: TokenEvent[] = [];

    const drawChips = () => {
        const counts = new Map<EventType, number>();
        for (const e of events) {
            counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
        }
        render(chips, ...EVENT_TYPES.map(t => el('button.chip', {
            type: 'button',
            title: t.description,
            'aria-pressed': String(enabled.has(t.type)),
            onclick: () => {
                if (enabled.has(t.type)) {
                    enabled.delete(t.type);
                } else {
                    enabled.add(t.type);
                }
                draw();
            },
        }, `${t.label} (${counts.get(t.type) ?? 0})`)));
    };

    const draw = () => {
        if (!ctx) {
            return;
        }
        drawChips();
        const label = (address: string) => ctx!.labels.get(address) ?? createAddressLabel(address);
        const shown = events.filter(e => enabled.has(e.type));
        summary.textContent = shown.length === 0 ? 'No events of the selected kinds in this window.' : `${shown.length} events. Times are UTC.`;
        render(list, ...shown.map(e => {
            const type = EVENT_TYPES.find(t => t.type === e.type)!;
            return el('li',
                el('span.time', formatDateTime(e.time, { seconds: true })),
                el('span', el(`span.badge.${e.type}`, type.label)),
                el('span.who', walletButton(e.from, label(e.from), store, true), ' → ', walletButton(e.to, label(e.to), store, true)),
                el('span.amount',
                    `${e.lowerBound ? '≥ ' : ''}${formatAmount(e.amount, e.asset)}`,
                    e.quoteAmount !== undefined && e.quoteAsset ? el('span.muted', ` + ${formatAmount(e.quoteAmount, e.quoteAsset)}`) : null,
                    ' ', link(bscscanTxUrl(e.hash), '↗'),
                ),
            );
        }));
    };

    return {
        element,
        render(next) {
            ctx = next;
            events = findEvents(next.window, next.market);
            draw();
        },
    };
}
