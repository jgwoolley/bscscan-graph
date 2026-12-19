export const NULL_ADDRESS = '0x0000000000000000000000000000000000000000';

export function incrementMap(map: Map<string, number>, key: string, amount: number) {
    map.set(key, (map.get(key) ?? 0) + amount);
}

/** "Wrapped BNB(WBNB)" -> "WBNB"; a token only known by its contract -> "0x8e77...e997". */
export function assetSymbol(asset: string) {
    return /\(([^()]+)\)$/.exec(asset)?.[1] ?? createAddressLabel(asset);
}

/** "0x1234567890abcdef" -> "0x1234...cdef", unless a name tag is available. */
export function createAddressLabel(address: string, nametag = '') {
    if (nametag !== '') {
        return nametag;
    }
    if (address.length <= 10) {
        return address;
    }
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

const SUFFIXES: [string, number][] = [
    ['T', 1_000_000_000_000],
    ['B', 1_000_000_000],
    ['M', 1_000_000],
    ['K', 1_000],
];

const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';

/**
 * Parses BscScan's human readable amounts, e.g. "1,234.5", "1.28 T", "4.32B", and
 * tiny amounts with a subscript zero count: "0.0₄5" (four zeros) is 0.00005.
 */
export function parseAmount(rawAmount: string) {
    const amount = rawAmount
        .replace(/^\s*(&gt;|>)\s*/, '') // "> 999 T": BscScan's display cap; the number is a lower bound.
        .replaceAll(',', '')
        .replace(/0([₀-₉]+)/u, (_, count: string) => '0'.repeat(Number([...count].map((digit) => SUBSCRIPT_DIGITS.indexOf(digit)).join(''))))
        .trim();
    for (const [suffix, multiplier] of SUFFIXES) {
        if (amount.toUpperCase().endsWith(suffix)) {
            return parseFloat(amount) * multiplier;
        }
    }
    return parseFloat(amount);
}

const SMALL_AMOUNT = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 });
const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** Below this, plain decimals turn into a long run of zeros. */
const TINY_AMOUNT = 0.001;

/** 1.2345e-22 -> "1.235×10⁻²²" */
function formatScientific(amount: number) {
    const [mantissa, exponent] = amount.toExponential(3).split('e');
    const superscript = String(Number(exponent)).replace('-', '⁻').replace(/\d/g, (digit) => SUPERSCRIPT_DIGITS[Number(digit)]);
    return `${Number(mantissa)}×10${superscript}`;
}

/**
 * Formats an amount the way BscScan does for large values ("1.28 T"), keeps 4 significant
 * digits for small ones (25.6 WBNB doesn't round to 26), and uses scientific notation for
 * tiny ones (1×10⁻²² BNB rather than 0.0000000000000000000001 BNB).
 */
export function formatAmount(amount: number, asset = '') {
    let text = amount !== 0 && Math.abs(amount) < TINY_AMOUNT ? formatScientific(amount) : SMALL_AMOUNT.format(amount);
    for (const [suffix, multiplier] of SUFFIXES.slice(0, 3)) {
        if (Math.abs(amount) >= multiplier) {
            text = `${Math.round(amount * 100 / multiplier) / 100} ${suffix}`;
            break;
        }
    }
    return asset ? `${text} ${assetSymbol(asset)}` : text;
}

// BscScan exports don't zero-pad the hour: "2021-06-12 2:09:59".
const NAIVE_DATE_TIME = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2})(:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/;

/**
 * Parses a date as UTC. Accepts epoch milliseconds ("1623384000000") and
 * timezone-less date/times ("2021-06-12 2:09:59", "2021-06-12T00:00"),
 * which `new Date()` would otherwise interpret in the browser's timezone.
 */
export function parseUtcDate(value: string) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
        return new Date(Number(trimmed));
    }
    const match = NAIVE_DATE_TIME.exec(trimmed);
    if (match) {
        const [, date, hour = '00', rest = ':00'] = match;
        return new Date(`${date}T${hour.padStart(2, '0')}${rest}Z`);
    }
    return new Date(trimmed);
}

/** Value for an `<input type="datetime-local">`, which this app treats as UTC. */
export function toDateTimeLocalValue(date: Date) {
    return date.toISOString().slice(0, 16);
}
