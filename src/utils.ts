const TEAM_WALLETS = new Set([
    '0xeea8bfa1195bc00d36a845a4a3084abc1f08585f',
    '0x24670241d16c6bf56489b090e02cb863bd82d105',
    '0xcb05a5c6844af14e0e0191b16395297cc41a6159',
    '0xcc2e3be672243bedce87b9adbf9a45d58bb89fc1',
    '0xdc0b4f54a56d5bd18affcb06b8ecf135767ef420',
    '0xb371f269389f035dcb67b277a8d457abe31b9801',
    '0x0e9e8dbdc78d52f6c98797a4cd2c6450872c1c16',
    '0x1e35e682bd5c892f8091216cf3877e6751253301',
    '0xf276b1f3eee7ce32be8a25f7179530ab0b7dda82',
    '0xc3358e2696d5ac0474793ad410b248fd75c38769',
]);

/** Token contract per exported asset name, used to link a wallet to its token transfers. */
export const TOKEN_CONTRACTS: Record<string, string> = {
    'ZOO(ZOO)': '0x8e7788ee2b1d3e5451e182035d6b2b566c2fe997',
};

export function incrementMap(map: Map<string, number>, key: string, amount: number) {
    map.set(key, (map.get(key) ?? 0) + amount);
}

export function isTeamWallet(address: string) {
    return TEAM_WALLETS.has(address.toLowerCase());
}

export function determineNodeShape(address: string) {
    return isTeamWallet(address) ? 'star' : 'ellipse';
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

/** Formats an amount the same way BscScan does, e.g. 1_280_000_000_000 -> "1.28 T". */
export function formatAmount(amount: number, asset = '') {
    let text = `${Math.round(amount)}`;
    for (const [suffix, multiplier] of SUFFIXES.slice(0, 3)) {
        if (Math.abs(amount) >= multiplier) {
            text = `${Math.round(amount * 100 / multiplier) / 100} ${suffix}`;
            break;
        }
    }
    return asset ? `${text} ${asset}` : text;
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
