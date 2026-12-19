// Hand-rolled SVG charts: no dependencies, no requests, themed through CSS classes (see style.css).
// Every chart has a tooltip layer and a table twin, so no value is reachable only by hovering.
import { DAY, HOUR, MINUTE, formatDateTime, formatTick } from "../analysis/time";
import { el, svg } from "./dom";

const MARGIN = { top: 8, right: 12, bottom: 22, left: 56 };

export type TooltipRow = [label: string, value: string, className?: string];

/** Linear scale helper. */
function scale(domain: [number, number], range: [number, number]) {
    const [d0, d1] = domain;
    const [r0, r1] = range;
    const span = d1 - d0 || 1;
    const fn = (v: number) => r0 + (v - d0) / span * (r1 - r0);
    fn.invert = (p: number) => d0 + (p - r0) / (r1 - r0) * span;
    return fn;
}

/** Round tick values: 1, 2, 5 × 10^n steps. */
export function niceTicks(min: number, max: number, count = 4): number[] {
    if (!(max > min)) {
        return [min];
    }
    const rough = (max - min) / count;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map(m => m * magnitude).find(s => (max - min) / s <= count) ?? magnitude * 10;
    const ticks: number[] = [];
    for (let v = Math.ceil(min / step) * step; v <= max + step / 1e6; v += step) {
        ticks.push(Math.round(v / step) * step);
    }
    return ticks;
}

const TIME_STEPS = [MINUTE, 5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 30 * DAY];

function timeTicks(start: number, end: number, maxTicks: number) {
    const step = TIME_STEPS.find(s => (end - start) / s <= maxTicks) ?? TIME_STEPS[TIME_STEPS.length - 1];
    const ticks: number[] = [];
    for (let t = Math.ceil(start / step) * step; t <= end; t += step) {
        ticks.push(t);
    }
    return { ticks, step };
}

/** A bar growing from a baseline, rounded at the data end only. */
function barPath(x: number, baseline: number, tip: number, width: number, radius = 4) {
    const r = Math.min(radius, width / 2, Math.abs(tip - baseline));
    if (r <= 0) {
        return '';
    }
    if (tip < baseline) { // grows upwards
        return `M${x},${baseline} V${tip + r} Q${x},${tip} ${x + r},${tip} H${x + width - r} Q${x + width},${tip} ${x + width},${tip + r} V${baseline} Z`;
    }
    return `M${x},${baseline} V${tip - r} Q${x},${tip} ${x + r},${tip} H${x + width - r} Q${x + width},${tip} ${x + width},${tip - r} V${baseline} Z`;
}

type FigureOptions = {
    title: string,
    subtitle?: string,
    legend?: { label: string, className: string, shape?: 'line' | 'rect' }[],
    height: number,
    draw: (width: number, height: number, tooltip: Tooltip) => SVGSVGElement,
    table: () => HTMLTableElement,
    className?: string,
};

export type Tooltip = {
    show: (clientX: number, clientY: number, heading: string, rows: TooltipRow[]) => void,
    hide: () => void,
};

/** Chart container: title, legend, the SVG (redrawn on resize), a tooltip and a table toggle. */
export function chartFigure(options: FigureOptions) {
    const body = el('div.chart-body');
    const tooltipEl = el('div.chart-tooltip', { hidden: true });
    const tableWrap = el('div.chart-table', { hidden: true });
    const figure = el(`figure.chart${options.className ? '.' + options.className : ''}`);
    const toggle = el('button.chart-toggle', { type: 'button', 'aria-pressed': 'false' }, 'Table');
    toggle.addEventListener('click', () => {
        const showTable = tableWrap.hidden;
        tableWrap.hidden = !showTable;
        body.hidden = showTable;
        toggle.setAttribute('aria-pressed', String(showTable));
        if (showTable && tableWrap.childElementCount === 0) {
            tableWrap.appendChild(options.table());
        }
    });
    figure.append(
        el('figcaption.chart-head',
            el('div', el('strong', options.title), options.subtitle ? el('span.muted', ' ', options.subtitle) : null),
            options.legend && options.legend.length > 1
                ? el('ul.legend', ...options.legend.map(item => el('li', el(`i.swatch.${item.shape === 'line' ? 'swatch-line' : 'swatch-rect'}.${item.className}`), item.label)))
                : null,
            toggle,
        ),
        body,
        tooltipEl,
        tableWrap,
    );

    const tooltip: Tooltip = {
        show(clientX, clientY, heading, rows) {
            tooltipEl.replaceChildren(el('div.tooltip-heading', heading), ...rows.map(([label, value, className]) =>
                el('div.tooltip-row', className ? el(`i.swatch.swatch-line.${className}`) : null, el('b', value), el('span', label))));
            tooltipEl.hidden = false;
            const bounds = figure.getBoundingClientRect();
            const width = tooltipEl.offsetWidth;
            let left = clientX - bounds.left + 12;
            if (left + width > bounds.width - 4) {
                left = clientX - bounds.left - width - 12;
            }
            tooltipEl.style.left = `${Math.max(4, left)}px`;
            tooltipEl.style.top = `${clientY - bounds.top - 8}px`;
        },
        hide() {
            tooltipEl.hidden = true;
        },
    };

    let drawnWidth = 0;
    const redraw = () => {
        const width = Math.floor(body.clientWidth);
        if (width < 40 || Math.abs(width - drawnWidth) < 2) {
            return;
        }
        drawnWidth = width;
        body.replaceChildren(options.draw(width, options.height, tooltip));
    };
    new ResizeObserver(redraw).observe(body);
    queueMicrotask(redraw);
    return figure;
}

function axes(width: number, height: number, x: (v: number) => number, y: (v: number) => number, xTicks: { ticks: number[], step: number }, yTicks: number[], formatY: (v: number) => string) {
    const group = svg('g', { class: 'axes' });
    for (const tick of yTicks) {
        group.append(
            svg('line', { class: 'grid', x1: MARGIN.left, x2: width - MARGIN.right, y1: y(tick), y2: y(tick) }),
            svg('text', { class: 'tick', x: MARGIN.left - 6, y: y(tick) + 3, 'text-anchor': 'end' }, formatY(tick)),
        );
    }
    for (const tick of xTicks.ticks) {
        group.append(svg('text', { class: 'tick', x: x(tick), y: height - 6, 'text-anchor': 'middle' }, formatTick(tick, xTicks.step)));
    }
    group.append(svg('line', { class: 'baseline', x1: MARGIN.left, x2: width - MARGIN.right, y1: y(yTicks[0]), y2: y(yTicks[0]) }));
    return group;
}

export type LinePoint = { x: number, y: number };

type LineOptions = {
    title: string,
    subtitle?: string,
    points: LinePoint[],
    domain: [number, number],
    formatY: (v: number) => string,
    yLabel: string,
    height?: number,
    className?: string,
};

/** A single-series line over time with a snapping crosshair. */
export function lineChart(options: LineOptions) {
    const points = options.points.filter(p => Number.isFinite(p.y));
    const height = options.height ?? 220;
    const draw = (width: number, h: number, tooltip: Tooltip) => {
        const root = svg('svg', { class: 'chart-svg', width, height: h, viewBox: `0 0 ${width} ${h}` });
        const x = scale(options.domain, [MARGIN.left, width - MARGIN.right]);
        const ys = points.map(p => p.y);
        const yMax = ys.length ? Math.max(...ys) : 1;
        const yTicks = niceTicks(0, yMax || 1);
        const y = scale([0, yTicks[yTicks.length - 1] || 1], [h - MARGIN.bottom, MARGIN.top]);
        root.append(axes(width, h, x, y, timeTicks(options.domain[0], options.domain[1], Math.max(2, Math.floor(width / 110))), yTicks, options.formatY));
        if (points.length === 0) {
            root.append(svg('text', { class: 'empty', x: width / 2, y: h / 2, 'text-anchor': 'middle' }, 'No trades in this window'));
            return root;
        }
        const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
        root.append(
            svg('path', { class: `area ${options.className ?? 's1'}`, d: `${d}V${y(0)}H${x(points[0].x)}Z` }),
            svg('path', { class: `line ${options.className ?? 's1'}`, d }),
        );
        const last = points[points.length - 1];
        root.append(svg('circle', { class: `dot ${options.className ?? 's1'}`, cx: x(last.x), cy: y(last.y), r: 4 }));

        const crosshair = svg('line', { class: 'crosshair', y1: MARGIN.top, y2: h - MARGIN.bottom, visibility: 'hidden' });
        const marker = svg('circle', { class: `dot ${options.className ?? 's1'}`, r: 5, visibility: 'hidden' });
        root.append(crosshair, marker);
        const move = (e: PointerEvent) => {
            const bounds = root.getBoundingClientRect();
            const px = e.clientX - bounds.left;
            const target = x.invert(px);
            let nearest = points[0];
            for (const p of points) {
                if (Math.abs(p.x - target) < Math.abs(nearest.x - target)) {
                    nearest = p;
                }
            }
            crosshair.setAttribute('x1', String(x(nearest.x)));
            crosshair.setAttribute('x2', String(x(nearest.x)));
            crosshair.setAttribute('visibility', 'visible');
            marker.setAttribute('cx', String(x(nearest.x)));
            marker.setAttribute('cy', String(y(nearest.y)));
            marker.setAttribute('visibility', 'visible');
            tooltip.show(e.clientX, e.clientY, formatDateTime(nearest.x), [[options.yLabel, options.formatY(nearest.y)]]);
        };
        root.addEventListener('pointermove', move);
        root.addEventListener('pointerleave', () => {
            crosshair.setAttribute('visibility', 'hidden');
            marker.setAttribute('visibility', 'hidden');
            tooltip.hide();
        });
        return root;
    };
    const table = () => simpleTable(['Time (UTC)', options.yLabel], points.map(p => [formatDateTime(p.x), options.formatY(p.y)]));
    return chartFigure({ title: options.title, subtitle: options.subtitle, height, draw, table });
}

export type BarSeries = { name: string, className: string, values: number[], direction: 'up' | 'down' };

type BarOptions = {
    title: string,
    subtitle?: string,
    buckets: { start: number, end: number }[],
    series: BarSeries[],
    formatY: (v: number) => string,
    height?: number,
};

/** Bars per time bucket; "down" series hang below the baseline, so buys and sells read as a diverging pair. */
export function barChart(options: BarOptions) {
    const height = options.height ?? 200;
    const hasDown = options.series.some(s => s.direction === 'down');
    const draw = (width: number, h: number, tooltip: Tooltip) => {
        const root = svg('svg', { class: 'chart-svg', width, height: h, viewBox: `0 0 ${width} ${h}` });
        const { buckets, series } = options;
        if (buckets.length === 0) {
            return root;
        }
        const domain: [number, number] = [buckets[0].start, buckets[buckets.length - 1].end];
        const x = scale(domain, [MARGIN.left, width - MARGIN.right]);
        const upMax = Math.max(0, ...series.filter(s => s.direction === 'up').flatMap(s => s.values));
        const downMax = Math.max(0, ...series.filter(s => s.direction === 'down').flatMap(s => s.values));
        const top = niceTicks(0, upMax || 1);
        const yTop = top[top.length - 1] || 1;
        const bottom = hasDown ? niceTicks(0, downMax || 1) : [0];
        const yBottom = bottom[bottom.length - 1] || 0;
        const y = scale([-yBottom, yTop], [h - MARGIN.bottom, MARGIN.top]);
        const yTicks = [...bottom.slice(1).map(v => -v).reverse(), ...top];
        root.append(axes(width, h, x, y, timeTicks(domain[0], domain[1], Math.max(2, Math.floor(width / 110))), yTicks, v => options.formatY(Math.abs(v))));
        root.append(svg('line', { class: 'baseline', x1: MARGIN.left, x2: width - MARGIN.right, y1: y(0), y2: y(0) }));

        const slot = (x(buckets[0].end) - x(buckets[0].start));
        const barWidth = Math.max(1, Math.min(24, slot - 2));
        const marks = svg('g');
        buckets.forEach((bucket, i) => {
            const left = x(bucket.start) + (slot - barWidth) / 2;
            for (const s of series) {
                const value = s.values[i] ?? 0;
                if (value <= 0) {
                    continue;
                }
                const tip = s.direction === 'up' ? y(value) : y(-value);
                const base = y(0) + (s.direction === 'up' ? -1 : 1); // 2px surface gap at the baseline between up and down
                marks.append(svg('path', { class: `bar ${s.className}`, d: barPath(left, base, tip, barWidth) }));
            }
            // The whole bucket column is the hit target, not just the painted bars.
            const hit = svg('rect', { class: 'hit', x: x(bucket.start), y: MARGIN.top, width: slot, height: h - MARGIN.top - MARGIN.bottom });
            hit.addEventListener('pointermove', (e) => tooltip.show(e.clientX, e.clientY, `${formatDateTime(bucket.start)} – ${formatDateTime(bucket.end)}`,
                series.map(s => [s.name, options.formatY(s.values[i] ?? 0), s.className])));
            hit.addEventListener('pointerleave', () => tooltip.hide());
            marks.append(hit);
        });
        root.append(marks);
        return root;
    };
    const table = () => simpleTable(['From (UTC)', ...options.series.map(s => s.name)],
        options.buckets.map((b, i) => [formatDateTime(b.start), ...options.series.map(s => options.formatY(s.values[i] ?? 0))]));
    return chartFigure({ title: options.title, subtitle: options.subtitle, height, draw, table, legend: options.series.map(s => ({ label: s.name, className: s.className })) });
}

export type HistogramBucket = { start: number, end: number, count: number };

type HistogramOptions = {
    buckets: HistogramBucket[],
    bucketSize: number,
    selection: [number, number] | null,
    unit: string,
    onSelect: (range: [number, number] | null) => void,
    height?: number,
};

/**
 * Activity over time that is also the time-range picker: drag across it to select a window,
 * click a bar for that bucket, double-click to clear. Returns the element plus a setter for the
 * selection so filter changes elsewhere are reflected without a full redraw.
 */
export function timeHistogram(options: HistogramOptions) {
    const height = options.height ?? 96;
    const margin = { top: 6, right: 12, bottom: 18, left: 12 };
    let selection = options.selection;
    let overlay: SVGRectElement | undefined;
    let xScale: ReturnType<typeof scale> | undefined;
    let bars: SVGPathElement[] = [];

    const paint = () => {
        if (!overlay || !xScale) {
            return;
        }
        if (selection) {
            overlay.setAttribute('x', String(xScale(selection[0])));
            overlay.setAttribute('width', String(Math.max(1, xScale(selection[1]) - xScale(selection[0]))));
            overlay.setAttribute('visibility', 'visible');
        } else {
            overlay.setAttribute('visibility', 'hidden');
        }
        options.buckets.forEach((bucket, i) => {
            const inside = !selection || (bucket.end > selection[0] && bucket.start <= selection[1]);
            bars[i]?.classList.toggle('outside', !inside);
        });
    };

    const draw = (width: number, h: number, tooltip: Tooltip) => {
        const root = svg('svg', { class: 'chart-svg histogram', width, height: h, viewBox: `0 0 ${width} ${h}` });
        const { buckets } = options;
        if (buckets.length === 0) {
            return root;
        }
        const domain: [number, number] = [buckets[0].start, buckets[buckets.length - 1].end];
        const x = scale(domain, [margin.left, width - margin.right]);
        xScale = x;
        const max = Math.max(1, ...buckets.map(b => b.count));
        const y = scale([0, max], [h - margin.bottom, margin.top]);
        const ticks = timeTicks(domain[0], domain[1], Math.max(2, Math.floor(width / 100)));
        for (const tick of ticks.ticks) {
            root.append(svg('text', { class: 'tick', x: x(tick), y: h - 4, 'text-anchor': 'middle' }, formatTick(tick, ticks.step)));
        }
        root.append(svg('line', { class: 'baseline', x1: margin.left, x2: width - margin.right, y1: y(0), y2: y(0) }));
        overlay = svg('rect', { class: 'brush', y: margin.top, height: h - margin.top - margin.bottom, x: 0, width: 0, visibility: 'hidden' });
        root.append(overlay);
        const slot = x(buckets[0].end) - x(buckets[0].start);
        const barWidth = Math.max(1, Math.min(24, slot - 2));
        bars = buckets.map(bucket => {
            const left = x(bucket.start) + (slot - barWidth) / 2;
            return svg('path', { class: 'bar s1', d: bucket.count > 0 ? barPath(left, y(0), Math.min(y(bucket.count), y(0) - 1), barWidth, 2) : '' });
        });
        root.append(...bars);

        const bucketAt = (clientX: number) => {
            const px = clientX - root.getBoundingClientRect().left;
            const t = x.invert(px);
            return buckets.find(b => t >= b.start && t < b.end) ?? (t < domain[0] ? buckets[0] : buckets[buckets.length - 1]);
        };
        let dragStart: number | undefined;
        let dragged = false;
        root.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) {
                return;
            }
            root.setPointerCapture(e.pointerId);
            dragStart = e.clientX;
            dragged = false;
        });
        root.addEventListener('pointermove', (e) => {
            const bucket = bucketAt(e.clientX);
            if (dragStart !== undefined) {
                if (Math.abs(e.clientX - dragStart) > 3) {
                    dragged = true;
                    const a = bucketAt(dragStart);
                    selection = [Math.min(a.start, bucket.start), Math.max(a.end, bucket.end) - 1];
                    paint();
                }
            }
            tooltip.show(e.clientX, e.clientY, `${formatDateTime(bucket.start)} – ${formatDateTime(bucket.end)}`, [[options.unit, String(bucket.count)]]);
        });
        root.addEventListener('pointerup', (e) => {
            if (dragStart === undefined) {
                return;
            }
            const bucket = bucketAt(e.clientX);
            if (!dragged) {
                selection = [bucket.start, bucket.end - 1];
                paint();
            }
            dragStart = undefined;
            options.onSelect(selection);
        });
        root.addEventListener('pointerleave', () => tooltip.hide());
        root.addEventListener('dblclick', () => {
            selection = null;
            paint();
            options.onSelect(null);
        });
        paint();
        return root;
    };
    const figure = chartFigure({
        title: 'Activity',
        subtitle: 'drag to select a time window, click a bar for that period, double-click to clear',
        height,
        draw,
        className: 'histogram-figure',
        table: () => simpleTable(['From (UTC)', 'To (UTC)', options.unit], options.buckets.map(b => [formatDateTime(b.start), formatDateTime(b.end), String(b.count)])),
    });
    return {
        element: figure,
        setSelection(range: [number, number] | null) {
            selection = range;
            paint();
        },
    };
}

export type Span = { label: string, start: number, end: number, count: number, note?: string };

/** One row per item with a bar from its first to its last time: shows what each export covers and where the gaps are. */
export function spanChart(options: { title: string, spans: Span[], domain: [number, number] }) {
    const rowHeight = 18;
    const labelWidth = 150;
    const height = 24 + options.spans.length * rowHeight + 8;
    const draw = (width: number, h: number, tooltip: Tooltip) => {
        const root = svg('svg', { class: 'chart-svg', width, height: h, viewBox: `0 0 ${width} ${h}` });
        const x = scale(options.domain, [labelWidth, width - MARGIN.right]);
        const ticks = timeTicks(options.domain[0], options.domain[1], Math.max(2, Math.floor((width - labelWidth) / 110)));
        for (const tick of ticks.ticks) {
            root.append(
                svg('line', { class: 'grid', x1: x(tick), x2: x(tick), y1: 14, y2: h - 8 }),
                svg('text', { class: 'tick', x: x(tick), y: 10, 'text-anchor': 'middle' }, formatTick(tick, ticks.step)),
            );
        }
        options.spans.forEach((span, i) => {
            const top = 20 + i * rowHeight;
            const left = x(span.start);
            const right = Math.max(left + 3, x(span.end));
            root.append(
                svg('text', { class: 'tick', x: labelWidth - 8, y: top + 12, 'text-anchor': 'end' }, span.label.length > 22 ? `…${span.label.slice(-21)}` : span.label),
                svg('rect', { class: 'bar s1', x: left, y: top + 3, width: right - left, height: rowHeight - 8, rx: 3 }),
            );
            const hit = svg('rect', { class: 'hit', x: 0, y: top, width, height: rowHeight });
            hit.addEventListener('pointermove', (e) => tooltip.show(e.clientX, e.clientY, span.label, [['rows', String(span.count)], ['from', formatDateTime(span.start, { seconds: true })], ['to', formatDateTime(span.end, { seconds: true })], ...(span.note ? [['', span.note] as TooltipRow] : [])]));
            hit.addEventListener('pointerleave', () => tooltip.hide());
            root.append(hit);
        });
        return root;
    };
    return chartFigure({
        title: options.title,
        height,
        draw,
        table: () => simpleTable(['File', 'Rows', 'From (UTC)', 'To (UTC)'], options.spans.map(s => [s.label, String(s.count), formatDateTime(s.start, { seconds: true }), formatDateTime(s.end, { seconds: true })])),
    });
}

export function simpleTable(headers: string[], rows: string[][]) {
    return el('table.data-table',
        el('thead', el('tr', ...headers.map(h => el('th', h)))),
        el('tbody', ...rows.map(r => el('tr', ...r.map(cell => el('td', cell))))),
    );
}
