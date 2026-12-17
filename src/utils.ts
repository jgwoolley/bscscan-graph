
export function incrementMap(map: Map<string, number>, key: string, amount: number) {
    const value = map.get(key);
    let newValue = amount;
    if(isFinite(value)) {
        newValue+=value;
    } 
    map.set(key, newValue);
}

export function determineNodeShape(address: string) {
    for(const team_address of [
        '0xeeA8bFA1195Bc00d36a845A4A3084aBC1f08585F',
        '0x24670241d16c6bf56489b090e02cb863bd82d105',
        '0xcb05a5c6844af14e0e0191b16395297cc41a6159',
        '0xcc2e3be672243bedce87b9adbf9a45d58bb89fc1',
        '0xdc0b4f54a56d5bd18affcb06b8ecf135767ef420',
        '0xb371f269389f035dcb67b277a8d457abe31b9801',
        '0x0e9e8dbdc78d52f6c98797a4cd2c6450872c1c16',
        '0x1e35e682bd5c892f8091216cf3877e6751253301',
        '0xf276b1f3eee7ce32be8a25f7179530ab0b7dda82',
        '0xc3358e2696d5ac0474793ad410b248fd75c38769',
    ]) {
        if(address.toLocaleUpperCase() === team_address.toLocaleUpperCase()) {
            return 'star';
        }
    }

    return 'ellipse';
}