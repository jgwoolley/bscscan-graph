import cytoscape from "cytoscape";
import { fetchTransactions } from "./fetchTransactions";
import { determineNodeShape, incrementMap } from "./utils";
import { summarizeTransactions } from "./summarizeTransactions";
import "./style.css";
import { createTransactionLabel, type SummarizedTransaction } from "./schemas";

function populateDatePicker(transactionCountByDate: Map<string, number>): HTMLSelectElement {
    const dateMenuElement = document.getElementById('date-menu') as HTMLSelectElement;
    if(!dateMenuElement) {
        return undefined;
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

function addNode(cy: cytoscape.Core, address: string, label: string) {
    if (address && cy.getElementById(address).empty()) {
        const shape = determineNodeShape(address);
        cy.add({ group: 'nodes', data: { id: address, label: label, shape: shape } });
    }
}

function createEdgeLabel(tx: SummarizedTransaction) {
    if(tx.amount > 1_000_000_000_000) {
        return `${Math.round(tx.amount * 100 / 1_000_000_000_000 ) / 100} T ${tx.asset}`;
    }
    else if(tx.amount > 1_000_000_000) {
        return `${Math.round(tx.amount * 100 / 1_000_000_000 ) / 100} B ${tx.asset}`;
    }
     else if(tx.amount > 1_000_000) {
        return `${Math.round(tx.amount * 100 / 1_000_000 ) / 100} M ${tx.asset}`;
    }

    return `${Math.round(tx.amount)} ${tx.asset}`;
}

async function main() {

    const cy = cytoscape({
        container: document.getElementById('cy'),
        style: [
            {
                selector: 'node',
                style: {
                    label: 'data(label)',
                    // @ts-expect-error
                    shape: 'data(shape)',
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

    const transactions = await fetchTransactions();
    let transactionCountByDate = new Map<string, number>();

    for(const tx of transactions) {
        incrementMap(transactionCountByDate, tx.Date, 1);
    }

    const dateMenuElement = populateDatePicker(transactionCountByDate);
    summarizeTransactions('', transactions);
    if(dateMenuElement) {
        dateMenuElement.addEventListener('change', (event) => {
            // @ts-expect-error
            const date = event.target.value;
            const {        
                summarizedTransactions,
                labelByAddress,
            } = summarizeTransactions(date, transactions);

            cy.elements().remove();
            for(const tx of summarizedTransactions) {
                const from_label = labelByAddress.get(tx.from_address);
                const to_label = labelByAddress.get(tx.to_address);
                const key = `${tx.asset}\t${tx.from_address}\t${tx.to_address}`;

                addNode(cy, tx.from_address, from_label);
                addNode(cy, tx.to_address, to_label);

                if (cy.getElementById(key).empty()) {
                    cy.add({ 
                        group: 'edges', 
                        data: { 
                            id: key, 
                            source: tx.from_address, 
                            target: tx.to_address, 
                            amount: tx.amount, 
                            prettyAmount: createEdgeLabel(tx) 
                        },
                    });
                }
            }

            cy.layout({
                name: 'cose',
                nodeRepulsion: 6000000,   // Default is ~4000. Increase dramatically to push nodes apart.
                idealEdgeLength: 50,    // Default is ~10-50. Increases the target length of edges.
                nodeOverlap: 50,         // Extra padding to prevent node collisions.
                gravity: 0.1,            // Lower values (e.g., 0.1 or 0.05) stop nodes from pulling toward the center.
                componentSpacing: 150    // Increases space between disconnected graph components.
            }).run();

        const selectedAddressElement = document.getElementById('selected-address') as HTMLAnchorElement | null;
        if(selectedAddressElement) {
            cy.on('select', 'node', function(evt) {
                const node = evt.target;
                const data = node.data();
                const id = data['id'];
                selectedAddressElement.href = `https://bscscan.com/token/0x8e7788ee2b1d3e5451e182035d6b2b566c2fe997?a=${id}#transactions`;
                selectedAddressElement.textContent = data['label'];
                console.log(data);
            });
            cy.on('select', 'edge', function(evt) {
                const node = evt.target;
                const {source, target} = node.data();
                selectedAddressElement.href = `https://bscscan.com/advanced-filter?txntype=2&fadd=${source}%2c${target}&tadd=${source}%2c${target}&age=2021-01-01T00%3a00%7e2021-12-31T14%3a32`;
                selectedAddressElement.textContent = `${createTransactionLabel(source, undefined)} <-> ${createTransactionLabel(target, undefined)}`;
            });
        }
        });
    }
}

main();