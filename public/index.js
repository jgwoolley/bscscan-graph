import cytoscape from "./dist/cytoscape.esm.min.mjs";

const cy = cytoscape({
    container: document.getElementById('cy'),
    // so we can see the ids
    style: [
    {
      selector: 'node',
      style: {
        'label': 'data(id)'
      }
    }
  ]
});

const addNode = (id) => {
    if (id && cy.getElementById(id).empty()) {
        cy.add({ group: 'nodes', data: { id, label: id } });
    }
};

function applyLayout() {
    cy.layout({
    name: 'cose',
    nodeRepulsion: 600000,   // Default is ~4000. Increase dramatically to push nodes apart.
    idealEdgeLength: 500,    // Default is ~10-50. Increases the target length of edges.
    nodeOverlap: 50,         // Extra padding to prevent node collisions.
    gravity: 0.1,            // Lower values (e.g., 0.1 or 0.05) stop nodes from pulling toward the center.
    componentSpacing: 150    // Increases space between disconnected graph components.
    }).run();
}


/**
 * 
 * @param {*} row 
 * @returns successfully parsed
 */
function parseRow(row) {
    const fileName = row['file_name'];
    const transaction = row['Transaction Hash'];
    const src = row['From'];
    const dest = row['To'];
    const amount = parseInt(row['Amount']);
    let daysAgo = row['Age'];
    if (!fileName || !transaction || !src || !dest || !daysAgo || !amount) {
        return null;
    }

    daysAgo = parseInt(daysAgo.substring(0, daysAgo.length - ' days ago'.length));

    const collectDate = new Date(parseInt(fileName.substring('export-advanced-filtered-'.length, fileName.length - '.csv'.length)));
    const transactionDate = new Date(collectDate);
    transactionDate.setDate(collectDate.getDate() - daysAgo);
    
    row['days_ago'] = daysAgo;
    row['collect_date'] = collectDate;
    row['transaction_date'] = transactionDate;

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

async function main() {
    try {
        const targetDate = new Date('2021-06-12T00:00:00');
        const rows = [];
        const rawRows = await (await fetch('data.json')).json();
        for(const rawRow of rawRows) {
            const row = parseRow(rawRow);
            if(!row) {
                continue;
            }
            if(!isSameDate(targetDate, row['transaction_date'])) {
                console.log(row);
                continue;
            }

            const transaction = row['Transaction Hash'];
            const src = row['From'];
            const dest = row['To'];

            addNode(src);
            addNode(dest);

            if (cy.getElementById(transaction).empty()) {
                cy.add({ group: 'edges', data: { id: transaction, source: src, target: dest } });
            }
        }
        applyLayout();
        const visibleNodes = cy.nodes(':visible').length;
        console.log({visibleNodes});

    } catch(error) {
        console.error('Request failed:', error)
    }
}

main();