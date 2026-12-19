export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const BUCKET_SIZES = [MINUTE, 5 * MINUTE, 15 * MINUTE, HOUR, 6 * HOUR, DAY, 7 * DAY];

/** The smallest bucket that splits the span into at most `maxBuckets` buckets. */
export function pickBucketSize(spanMs: number, maxBuckets = 120) {
    return BUCKET_SIZES.find(size => spanMs / size <= maxBuckets) ?? BUCKET_SIZES[BUCKET_SIZES.length - 1];
}

export type Bucket<T> = { start: number, end: number, items: T[] };

/** Groups items by time into fixed-size buckets covering [start, end]. Empty buckets are kept so gaps show. */
export function bucketize<T>(items: T[], time: (item: T) => number, start: number, end: number, size: number): Bucket<T>[] {
    const first = Math.floor(start / size) * size;
    const count = Math.max(1, Math.ceil((end - first + 1) / size));
    const buckets: Bucket<T>[] = Array.from({ length: count }, (_, i) => ({ start: first + i * size, end: first + (i + 1) * size, items: [] }));
    for (const item of items) {
        const index = Math.floor((time(item) - first) / size);
        if (index >= 0 && index < count) {
            buckets[index].items.push(item);
        }
    }
    return buckets;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "Jun 12, 02:44" in UTC; adds the year when it isn't this year's data, seconds on request. */
export function formatDateTime(date: Date | number, { seconds = false, year = false }: { seconds?: boolean, year?: boolean } = {}) {
    const d = typeof date === 'number' ? new Date(date) : date;
    const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${seconds ? `:${pad(d.getUTCSeconds())}` : ''}`;
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${year ? `, ${d.getUTCFullYear()}` : ''}, ${time}`;
}

export function formatDate(date: Date | number) {
    const d = typeof date === 'number' ? new Date(date) : date;
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** Axis tick label for a time axis, detailed enough for the bucket size. */
export function formatTick(ms: number, bucketSize: number) {
    const d = new Date(ms);
    if (bucketSize >= DAY) {
        return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
    }
    const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` : time;
}

export function formatDuration(ms: number) {
    if (ms >= DAY) {
        return `${Math.round(ms / DAY * 10) / 10} d`;
    }
    if (ms >= HOUR) {
        return `${Math.round(ms / HOUR * 10) / 10} h`;
    }
    return `${Math.round(ms / MINUTE)} min`;
}
