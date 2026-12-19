import cytoscape from "cytoscape";
import { fetchTransactions } from "./fetchTransactions";
import { determineNodeShape, incrementMap } from "./utils";
import { summarizeTransactions } from "./summarizeTransactions";
import "./style.css";
import { createTransactionLabel, QueryFilterSchema, UpdateQueryFilterSchema, type CountTransactionsResult, type QueryFilter, type QueryFunctionParams, type SummarizedTransaction, type Transactions } from "./schemas";
import z from "zod";
import { countTransactions } from "./countTransactions";

function addNode(cy: cytoscape.Core, address: string, label: string) {
    if (address && cy.getElementById(address).empty()) {
        const shape = determineNodeShape(address);
        cy.add({ group: 'nodes', data: { id: address, label: label, shape: shape } });
    }
}

function createEdgeLabel(tx: {amount: number, asset: string}) {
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

function setupUpdateForm({transactionCountByDate}: CountTransactionsResult) {
    const dateSelectElement = document.querySelector<HTMLSelectElement>('#dt-update-date');
    if(!dateSelectElement) {
        return;
    }

    transactionCountByDate.forEach((transactionCount, date) => {
        const optionElement = document.createElement('option');
        optionElement.setAttribute("value", date);
        optionElement.textContent = `${date} (${transactionCount})`;
        dateSelectElement.appendChild(optionElement);
    }); 

    const updateFormElement = document.querySelector<HTMLFormElement>('#filter-update-form');
    if(!updateFormElement) {
        return;
    }

    if(updateFormElement) {
        updateFormElement.addEventListener('submit', (e) => {
            e.preventDefault();
            const formData = Object.fromEntries(new FormData(updateFormElement));
            const formResult = UpdateQueryFilterSchema.safeParse(formData);
            if(formResult.error) {
                alert('Failed to Update Form');
                console.error(z.prettifyError(formResult.error), formData);
                return;
            }
            const filter = formResult.data;

            const dateFieldElement = document.querySelector<HTMLInputElement>(filter.field === 'start' ? '#dt-start': '#dt-end');
            if(dateFieldElement) {
                dateFieldElement.valueAsNumber = filter.date.getTime();
            }
        });
    }
}

function writeSearchParams(filter: QueryFilter) {
    const url = new URL(window.location.href);

    url.searchParams.set('start',  filter.start.getTime().toString());
    url.searchParams.set('end', filter.end.getTime().toString());
    url.searchParams.set('asset', filter.asset);
    url.searchParams.set('count', filter.count.toString());
    url.searchParams.set('onlyTeams', filter.onlyTeams.toString());
    url.searchParams.set('dangleCount', filter.dangleCount.toString());

    history.replaceState(null, '', url);
}

function readSearchParams() {
    const searchParams = new URLSearchParams(location.search);
    if(searchParams.size === 0) {
        return;
    }
    const formData = Object.fromEntries(searchParams);
    formData['start'] = new Date(parseInt(formData['start'])).toString();
    formData['end'] = new Date(parseInt(formData['end'])).toString();

    const formResult = QueryFilterSchema.safeParse(formData);
    if(formResult.error) {
        alert('Failed to Update Form');
        console.error(z.prettifyError(formResult.error), formData);
        return;
    }
    const filter = formResult.data;
    console.log('Read urlSearchParams', filter);

    const startElement = document.querySelector<HTMLInputElement>('#dt-start');
    if(filter.start != undefined && startElement) {
        startElement.valueAsNumber = filter.start.getTime();
    }
    const endElement = document.querySelector<HTMLInputElement>('#dt-end');
    if(filter.end != undefined && endElement) {
        endElement.valueAsNumber = filter.end.getTime();
    }
    const assetElement = document.querySelector<HTMLInputElement>('#dt-asset');
    if(filter.asset != undefined && assetElement) {
        assetElement.value = filter.asset;
    }
    const countElement = document.querySelector<HTMLInputElement>('#dt-count');
    if(filter.count != undefined && countElement) {
        countElement.valueAsNumber = filter.count;
    }
    const onlyTeamsElement = document.querySelector<HTMLInputElement>('#dt-onlyTeams');
    if(filter.onlyTeams != undefined && onlyTeamsElement) {
        onlyTeamsElement.checked = filter.onlyTeams;
    }
    const dangleElement = document.querySelector<HTMLInputElement>('#dt-dangleCount');
    if(filter.dangleCount != undefined  && dangleElement) {
        dangleElement.valueAsNumber = filter.dangleCount;
    }

    return filter;
}

function summarizetransactionSummaryByDirectionByWallet({summarizedTransactions, labelByAddress}: {summarizedTransactions: SummarizedTransaction[], labelByAddress: Map<string, string>}) {
    const assetSelectElement = document.querySelector<HTMLElement>('#transactionSummaryByDirectionByWallet');
    if(!assetSelectElement) {
        return;
    }
    
    const addresses = new Set<string>();
    const fromResults = new Map<string, number>();
    const toResults = new Map<string, number>();
    for(const tx of summarizedTransactions) {
        incrementMap(fromResults, tx.from_address, tx.amount);
        incrementMap(toResults, tx.to_address, tx.amount);
        addresses.add(tx.from_address);
        addresses.add(tx.to_address);
    }

    let differenceResult = new Map<string, number>();
    for(const address of addresses) {
        const toAmount = toResults.get(address) ?? 0;
        const fromAmount = fromResults.get(address) ?? 0;
        differenceResult.set(address, toAmount - fromAmount);
    }

    differenceResult = new Map([...differenceResult.entries()].sort((a, b) => b[1] - a[1]));

    differenceResult.forEach((difference, address) =>{
        const tr = document.createElement('tr');
        const addressElement = document.createElement('td');
        addressElement.textContent = labelByAddress.get(address) ?? address;
        const toElement = document.createElement('td');
        toElement.textContent = createEdgeLabel({amount: toResults.get(address) ?? 0, asset: 'ZOO'}); // TODO: Harded Coded
        const fromElement = document.createElement('td');
        fromElement.textContent = createEdgeLabel({amount: fromResults.get(address) ?? 0, asset: 'ZOO'}); // TODO: Harded Coded

        const differenceElement = document.createElement('td');
        differenceElement.textContent = createEdgeLabel({amount: difference, asset: 'ZOO'}); // TODO: Harded Coded


        tr.appendChild(addressElement);
        tr.appendChild(toElement);
        tr.appendChild(fromElement);
        tr.appendChild(differenceElement);
        assetSelectElement.appendChild(tr);
    });
}


function queryGraph({cy, transactions, filter, countTransactionsResult: {transactionCountByAddress}}: QueryFunctionParams & {filter: QueryFilter}) {
    const {        
        summarizedTransactions,
        labelByAddress,
    } = summarizeTransactions({filter, transactions});

    // summarizetransactionSummaryByDirectionByWallet({summarizedTransactions, labelByAddress});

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

    if(filter.dangleCount !== 0) {
        cy.nodes().filter(n => n.degree(false) <= filter.dangleCount).remove();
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
            selectedAddressElement.textContent = `${(data['label'])} (${transactionCountByAddress.get(data['id'])} Transactions)`;
            console.log(data);
        });
        cy.on('select', 'edge', function(evt) {
            const node = evt.target;
            const {source, target} = node.data();
            selectedAddressElement.href = `https://bscscan.com/advanced-filter?txntype=2&fadd=${source}%2c${target}&tadd=${source}%2c${target}&age=2021-01-01T00%3a00%7e2021-12-31T14%3a32`;
            selectedAddressElement.textContent = `${createTransactionLabel(source, undefined)} <-> ${createTransactionLabel(target, undefined)}`;
        });
    }
}

function setupForm(params: QueryFunctionParams) {
    const assetSelectElement = document.querySelector<HTMLSelectElement>('#dt-asset');
    if(assetSelectElement) {
        assetSelectElement.replaceChildren();
        for(const [key, count] of params.countTransactionsResult.transactionCountByAsset.entries()) {
            const optionElement = document.createElement('option');
            optionElement.value = key;
            optionElement.textContent = `${key} (${count})`;
            assetSelectElement.appendChild(optionElement);
        }
    }
    const filterFormElement = document.querySelector<HTMLFormElement>('#filter-form');
    if(!filterFormElement) {
        return filterFormElement;
    }

    filterFormElement.addEventListener('submit', (e) => {
        e.preventDefault();
        const formData = Object.fromEntries(new FormData(filterFormElement));
        const formDataResult = QueryFilterSchema.safeParse(formData);
        if(formDataResult.error) {
            console.error(z.prettifyError(formDataResult.error), formData);
            alert('Failed to Query');
            return;
        }
        const filter = formDataResult.data;
        writeSearchParams(filter);
        console.log('Filter', filter);
        
    });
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
                    'width': 'mapData(amount, 0, 1000000000000, 0.5, 12)',
                    'label': 'data(prettyAmount)',
                    'curve-style': 'bezier',
                    'target-arrow-shape': 'triangle',
                    'text-rotation': 'autorotate',
                },
            },
        ]
    });

    const transactions = await fetchTransactions();

    const countTransactionsResult = countTransactions({transactions});

    setupUpdateForm(countTransactionsResult);
    setupForm({cy, transactions, countTransactionsResult});
    const filter = readSearchParams();
    queryGraph({cy, transactions, filter,countTransactionsResult});
}

main();