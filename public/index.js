import cytoscape from "./dist/cytoscape.esm.min.mjs";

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

const cy = cytoscape({
    container: document.getElementById('cy'),
    // so we can see the ids
    style: [
        {
            selector: 'node',
            style: {
                'label': 'data(label)',
                'background-color': 'data(color)',
            },
        },
        {
            selector: 'edge',
            style: {
                'label': 'data(prettyAmount)',
                'curve-style': 'bezier', // Automatically separates opposing edges
                'target-arrow-shape': 'triangle',
                'text-rotation': 'autorotate', // Keeps edge labels aligned with the curve
                // 'line-color': 'data(color)',         // Edge line color
                // 'target-arrow-color': 'data(color)', // Arrow color (for directed edges)
            },
        },
    ]
});

const teamWallets = [
    '0x24670241d16c6bf56489b090e02cb863bd82d105',
    '0xcb05a5c6844af14e0e0191b16395297cc41a6159',
    '0xcc2e3be672243bedce87b9adbf9a45d58bb89fc1',
    '0xdc0b4f54a56d5bd18affcb06b8ecf135767ef420',
    '0xb371f269389f035dcb67b277a8d457abe31b9801',
    '0x0e9e8dbdc78d52f6c98797a4cd2c6450872c1c16',
    '0x1e35e682bd5c892f8091216cf3877e6751253301',
    '0xf276b1f3eee7ce32be8a25f7179530ab0b7dda82',
    '0xc3358e2696d5ac0474793ad410b248fd75c38769',
];

const addNode = (id) => {
    if (id && cy.getElementById(id).empty()) {
        let color = 'grey';
        if(id === '0xa1c80355e5633d5d6c50345bc362de6320e8ad7a') {
            color = 'blue';
        }
        else if(teamWallets.includes(id)) {
            color = 'red';
        }
        const label = `${id.substring(0, 6)}...${id.substring(id.length - 4, id.length)}`;
        cy.add({ group: 'nodes', data: { id, label, color, } });
    }
};

function applyLayout() {
    cy.layout({
        name: 'cose',
        nodeRepulsion: 6000000,   // Default is ~4000. Increase dramatically to push nodes apart.
        idealEdgeLength: 50,    // Default is ~10-50. Increases the target length of edges.
        nodeOverlap: 50,         // Extra padding to prevent node collisions.
        gravity: 0.1,            // Lower values (e.g., 0.1 or 0.05) stop nodes from pulling toward the center.
        componentSpacing: 150    // Increases space between disconnected graph components.
    }).run();
}

/**
 * 
 * @param {string} amount 
 */
function parseAmount(amount) {
    if(amount.endsWith(' B')) {
        return parseFloat(amount) * 1_000_000_000;
    } else if(amount.endsWith(' M')) {
        return parseFloat(amount) * 1_000_000;
    }
    
    return parseFloat(amount);
}

/**
 * 
 * @param {*} row 
 */
function determineCollectDate(row) {
    const file_name = row['file_name'];
    if(file_name.startsWith('export-advanced-filtered-')) {
        return new Date(parseInt(file_name.substring('export-advanced-filtered-'.length, file_name.length - '.csv'.length)));
    }

    return undefined;
}

/**
 * 
 * @param {*} row 
 */
function calculateDateTime(row) {
    let transaction_date = undefined;
    const collect_date = determineCollectDate(row);
    row['collect_date'] = collect_date;

    for(const field of ['Date Time (UTC)', 'DateTime (UTC)']) {
        if(Object.hasOwn(row, field)) {
            transaction_date = new Date(row[field]);
        }
    }

    if(!transaction_date && collect_date) {
        let days_ago = row['Age'];
        days_ago = parseInt(days_ago.substring(0, days_ago.length - ' days ago'.length));
        row['days_ago'] = days_ago;
        transaction_date = new Date(collect_date);
        transaction_date.setDate(collect_date.getDate() - days_ago);
    }

    if(!transaction_date) {
        transaction_date = undefined;
    }

    row['transaction_date'] = transaction_date;
}

/**
 * 
 * @param {*} row 
 * @returns successfully parsed
 */
function parseRow(row) {
    if(row['Amount'] === '0') {
        return null;
    }

    if(row['Asset'] !== "ZOO(ZOO)") {
        return null;
    }

    for(const field of [
        'file_name',
        'Transaction Hash',
        'From',
        'To',
        'Amount',
    ]) {
        const value = row[field];
        if(!value) {
            console.warn(`Dropped, Invalid "${field}" Field`, row)
            return null;
        }
    }

    const amount = parseAmount(row['Amount']);
    row['amount_parsed'] = amount;
    if (!amount) {
        console.warn('failed to parse "amount_parsed"', row);
        return null;
    }

    calculateDateTime(row);

    if(!row['transaction_date']) {
        console.warn('failed to parse "transaction_date"', row);
        return null;
    }

    return row;
}

/**
 * 
 * @param {Date} src 
 * @param {Date} dst 
 */
function isSameDate(src, dst) {
    return src.getFullYear() === dst.getFullYear() &&
        src.getMonth() === dst.getMonth() &&
        src.getDay() === dst.getDay();
}

/**
 * 
 * @param {number} amount 
 */
function makePrettyAmount(amount) {
    if(amount >= 1_000_000_000) {
        return `${Math.round(amount / 1_000_000_000)} B`;
    }
    if(amount >= 1_000_000) {
        return `${Math.round(amount / 1_000_000)} M`;
    }

    return `${amount}`;
}

/**
 * 
 * @param {Date} date 
 */
async function createGraph(targetDate) {
    try {
        cy.elements().remove();

        const transactionAmounts = new Map();
        const rawRows = await (await fetch('data.json')).json();
        let transactionsPerDay = new Map();
        for(const rawRow of rawRows) {
            const row = parseRow(rawRow);
            if(!row) {
                continue;
            }
            const date = row['transaction_date'];

            incrementMap(transactionsPerDay, date.toLocaleDateString('en-CA'), 1);
            
            if(!isSameDate(targetDate, date)) {
                continue;
            }

            const src = row['From'];
            const dest = row['To'];
            const key = `${src}\t${dest}`
            const amount = row['amount_parsed']
            const newAmount = (transactionAmounts.get(key) ?? 0) + amount;
            transactionAmounts.set(key, newAmount);
        }

        transactionAmounts.forEach((amount, key) => {
            const split = key.split('\t');
            const src = split[0];
            const dest = split[1];

            if(amount < 1_000) {
                return;
            }

            const prettyAmount = makePrettyAmount(amount);

            addNode(src);
            addNode(dest);

            const color = '0xa1c80355e5633d5d6c50345bc362de6320e8ad7a' === src ? 'blue': 'red';

            if (cy.getElementById(key).empty()) {
                cy.add({ group: 'edges', data: { id: key, source: src, target: dest, amount, prettyAmount, color, } });
            }
        })

        applyLayout();
        const visibleNodes = cy.nodes(':visible').length;
        console.log({visibleNodes});
        transactionsPerDay = new Map([...transactionsPerDay.entries()].sort());

        const dateMenuElement = document.getElementById('date-menu');
        if(dateMenuElement) {
            dateMenuElement.replaceChildren();
            
            const optionElement = document.createElement('option');
            optionElement.setAttribute("value", "");
            optionElement.textContent = '-- Choose an option --';
            dateMenuElement.appendChild(optionElement);

            transactionsPerDay.forEach((transactionCount, date) => {
                const optionElement = document.createElement('option');
                optionElement.setAttribute("value", date);
                optionElement.textContent = `${date} (${transactionCount})`;
                dateMenuElement.appendChild(optionElement);

                if(targetDate.toLocaleDateString('en-CA') === date) {
                    dateMenuElement.value = date;
                }
            });      
        }

    } catch(error) {
        console.error('Request failed:', error)
    }
}



createGraph(new Date('2021-06-14T00:00:00'));

const dateMenuElement = document.getElementById('date-menu');
if(dateMenuElement) {
    dateMenuElement.addEventListener('change', (event) => {
        const selectedValue = new Date(event.target.value);
        createGraph(selectedValue);
    });
}

cy.on('select', 'node', function(evt) {
  const node = evt.target;
  const data = node.data();
  console.log('Node data:', data);
  const id = data['id'];
  console.log(`https://bscscan.com/token/0x8e7788ee2b1d3e5451e182035d6b2b566c2fe997?a=${id}#transactions`)
});