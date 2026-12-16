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
    nodeRepulsion: 400000,   // Default is ~4000. Increase dramatically to push nodes apart.
    idealEdgeLength: 200,    // Default is ~10-50. Increases the target length of edges.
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
    const transaction = row['Transaction Hash'];
    const src = row['From'];
    const dest = row['To'];
    if (!transaction || !src || !dest) {
        return false;
    }
    addNode(src);
    addNode(dest);

    if (cy.getElementById(transaction).empty()) {
        cy.add({ group: 'edges', data: { id: transaction, source: src, target: dest } });
    }
    
    return true;
}

async function main() {
    try {
        const rows = await (await fetch('data.json')).json();
        for(const row of rows) {
            parseRow(row);
        }
        applyLayout();
        const visibleNodes = cy.nodes(':visible').length;
        console.log({visibleNodes});

    } catch(error) {
        console.error('Request failed:', error)
    }
}

main();