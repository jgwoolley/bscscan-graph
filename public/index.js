import cytoscape from "./dist/cytoscape.esm.min.mjs";

/**
 * @typedef {{
 *  "Transaction Hash": string,
 *  "Status": string,
 *  "Method": string,
 *  "BlockNo": string,
 *  "DateTime (UTC)": string,
 *  "From": string,
 *  "From_Nametag": string,
 *  "To": string,
 *  "To_Nametag": string,
 *  "Amount": string,
 *  "Value (USD)": string,
 * }} RawTransaction
 */

/**
 * @typedef {{
 *  "transaction_hash": string,
 *  "status": string,
 *  "method": string,
 *  "block_no": string,
 *  "transaction_date": Date,
 *  "from": string,
 *  "from_label": string,
 *  "to": string,
 *  "to_label": string,
 *  "amount": number,
 * }} Transaction
 */

/**
 * @typedef {{
 *  "from": string,
 *  "from_label": string,
 *  "to": string,
 *  "to_label": string,
 *  "amount": number,
 * }} TransactionSummary
 */

/**
 * 
 * @returns {Promise<RawTransaction[]>}
 */
async function fetchRawRows() {
    const response = await fetch('data.json');

    /** @type {RawTransaction[]} */
    const rawRows = await response.json();
    const beforeCount = rawRows.length;

    /** @type {Set<string>} */
    const deduplicated = new Set();
    
    rawRows.forEach(row => {
        const rowJson = JSON.stringify(row);
        deduplicated.add(rowJson);
    });
    rawRows.length = 0;

    for(const rowJson of deduplicated) {
        const rawRow = JSON.parse(rowJson);
        rawRows.push(rawRow);
    }

    console.log(`Deduplicated: Previously ${beforeCount}, now ${rawRows.length}`)

    return rawRows;
}

/**
 * 
 * @param {string} address 
 * @param {string} nametag 
 */
function createTransactionLabel(id, nametag) {
    if(!nametag || nametag === "") {
        return `${id.substring(0, 6)}...${id.substring(id.length - 4, id.length)}`;
    }

    return nametag;
}



/**
 * 
 * @param {RawTransaction} rawRow 
 * @returns {Transaction}
 */
function parseRow(rawRow) {
    const from = rawRow['From'];
    const to = rawRow['To'];
    return {
        transaction_hash : rawRow["Transaction Hash"],
        status: rawRow['Status'],
        method: rawRow['Method'],
        block_no: rawRow['BlockNo'],
        transaction_date: new Date(rawRow['DateTime (UTC)']),
        from,
        from_label: createTransactionLabel(from, rawRow['From_Nametag']),
        to,
        to_label: createTransactionLabel(to, rawRow['To_Nametag']),
        amount: parseFloat(rawRow['Amount'].replaceAll(",","")),
    };
}

/**
 * 
 * @param {Map<*,number>} map 
 * @param {*} key 
 * @param {number} amount 
 */
function incrementMap(map, key, amount) {
    const value = map.get(key);
    let newValue = amount;
    if(isFinite(value)) {
        newValue+=value;
    } 
    map.set(key, newValue);
}

/**
 * 
 * @param {Map<string, number>} transactionCountByDate 
 * @returns {HTMLElement}
 */
function populateDatePicker(transactionCountByDate) {
    const dateMenuElement = document.getElementById('date-menu');
    if(!dateMenuElement) {
        return dateMenuElement;
    }

    const optionElement = document.createElement('option');
    optionElement.setAttribute("value", "");
    optionElement.textContent = '-- Choose an option --';
    dateMenuElement.appendChild(optionElement);

    transactionCountByDate.forEach((transactionCount, date) => {
        const optionElement = document.createElement('option');
        optionElement.setAttribute("value", date);
        optionElement.textContent = `${date} (${transactionCount})`;
        dateMenuElement.appendChild(optionElement);
    }); 

    return dateMenuElement;
}

/**
 * 
 * @param {Transaction} row 
 */
function getRowDate(row) {
    return row.transaction_date.toLocaleDateString('en-CA');
}

/**
 * 
 * @param {string} address 
 */
function determineNodeShape(address) {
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
        if(address === team_address) {
            return 'star';
        }
    }

    return 'ellipse';
}


/**
 * 
 * @param {any} cy
 * @param {string} address 
 * @param {string} label 
 */
function addNode(cy, address, label) {
    if (address && cy.getElementById(address).empty()) {
        const shape = determineNodeShape(address);
        cy.add({ group: 'nodes', data: { id: address, label: label, shape: shape } });
    }
}

async function main() {
    const rawRows = await fetchRawRows();

    /** @type {Map<string, number>} */
    let transactionCountByDate = new Map();

    /** @type {Transaction[]} */
    const rows = [];

    for(const rawRow of rawRows) {
        const row = parseRow(rawRow);
        rows.push(row);
        incrementMap(transactionCountByDate, getRowDate(row), 1);
    }

    const cy = cytoscape({
        container: document.getElementById('cy'),
        // so we can see the ids
        style: [
            {
                selector: 'node',
                style: {
                    'label': 'data(label)',
                    'shape': 'data(shape)'
                },
            },
            {
                selector: 'edge',
                style: {
                    'label': 'data(prettyAmount)',
                    'curve-style': 'bezier',
                    'target-arrow-shape': 'triangle',
                    'text-rotation': 'autorotate',
                },
            },
        ]
    });

    transactionCountByDate = new Map([...transactionCountByDate.entries()].sort());
    const dateMenuElement = populateDatePicker(transactionCountByDate);
    dateMenuElement.addEventListener('change', (event) => {
        const selectedValue = event.target.value;
        
        /** @type {Map<string, number>} */
        let transactionByAmount = new Map();

        /** @type {Map<string, string>} */
        let labelByAddress = new Map();

        rows.filter(row => selectedValue === getRowDate(row)).forEach((row) => {
            const key = `${row.from}\t${row.to}`;
            labelByAddress.set(row.from, row.from_label);
            labelByAddress.set(row.to, row.to_label);

            incrementMap(transactionByAmount, key, row.amount);
            
        });
        cy.elements().remove();
        transactionByAmount.forEach((amount, key) => {
            const split = key.split('\t');
            const from_address = split[0];
            const to_address = split[1];
            const from_label = labelByAddress.get(from_address);
            const to_label = labelByAddress.get(to_address);

            addNode(cy, from_address, from_label);
            addNode(cy, to_address, to_label);

            if (cy.getElementById(key).empty()) {
                cy.add({ group: 'edges', data: { id: key, source: from_address, target: to_address, amount, prettyAmount: Math.round(amount)} });
            }
        });
        cy.layout({
            name: 'cose',
            nodeRepulsion: 6000000,   // Default is ~4000. Increase dramatically to push nodes apart.
            idealEdgeLength: 50,    // Default is ~10-50. Increases the target length of edges.
            nodeOverlap: 50,         // Extra padding to prevent node collisions.
            gravity: 0.1,            // Lower values (e.g., 0.1 or 0.05) stop nodes from pulling toward the center.
            componentSpacing: 150    // Increases space between disconnected graph components.
        }).run();

        const selectedAddressElement = document.getElementById('selected-address');
        if(selectedAddressElement) {
            cy.on('select', 'node', function(evt) {
                const node = evt.target;
                const data = node.data();
                const id = data['id'];
                selectedAddressElement.href = `https://bscscan.com/token/0x8e7788ee2b1d3e5451e182035d6b2b566c2fe997?a=${id}#transactions`;
                selectedAddressElement.textContent = data['label'];
                console.log(data);
            });
        }
    });
}

main();