import cytoscape from "./dist/cytoscape.esm.min.mjs";

/**
 * 
 * @param {File} file 
 */
async function parseCsv(file) {
    const rows = [];
    const lines = (await file.text()).trim().split(/\r?\n/);
    const headers = lines[0].split(',');
    for(const line of lines.splice(1)) {
        const row = {};
        rows.push(row);
        line.split(',').map((value , index) => {
            const header = headers[index];
            row[header] = value;
        })
    }

    return rows;
}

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
    const layout = cy.layout({
        name: 'cose', // or 'dagre', 'grid', 'circle', etc.
        animate: true,
        animationDuration: 300,
        fit: false // Set to true if you want the camera to re-center on the whole graph
    });

    layout.run();
}

/**
 * 
 * @param {File} file 
 */
async function parseFile(file) {
    console.log(`Parsing ${file.name}`)
    const parsed = await parseCsv(file);
    const rows = Array.isArray(parsed) ? parsed : [parsed];

    let count = 0;
    for (const row of rows) {
        const transaction = row['Transaction Hash'];
        const src = row['From'];
        const dest = row['To'];
        if (!transaction || !src || !dest) {
            console.warn('Skipped', row, { transaction, src, dest });
            continue;
        }
        count++;
        addNode(src);
        addNode(dest);

        if (cy.getElementById(transaction).empty()) {
            cy.add({ group: 'edges', data: { id: transaction, source: src, target: dest } });
        }
    }
    console.log(`Parsed ${count} rows from ${file.name}`);
}

/**
 * 
 * @param {FileList} files 
 */
async function handleFiles(files) {
    console.log(`${files.length} file(s)`)
    for (const file of files) {
       parseFile(file);
    }

    applyLayout();
}

const dropzone = document.getElementById("dropzone");

dropzone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", e => { 
    if (e.target.files.length) {
        handleFiles(e.target.files);
    } else {
        console.log("No files uploaded")
    }
});

["dragenter", "dragover"].forEach(evt =>
    dropzone.addEventListener(evt, e => { e.preventDefault(); dropzone.classList.add("drag"); }));
["dragleave", "drop"].forEach(evt =>
    dropzone.addEventListener(evt, e => { e.preventDefault(); dropzone.classList.remove("drag"); }));
dropzone.addEventListener("drop", e => {
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
});

async function main() {
    try {
        const files = await (await fetch('data.json')).json();
        files.forEach(async (fileUrl) => {
            console.log(fileUrl);
            const response = await fetch(fileUrl);
            if(response.ok) {
                const blob = await response.blob();
                const file = new File([blob], fileUrl, { type: blob.type });
                parseFile(file);
            } else {
                console.log('Failed', fileUrl);
            }
        })

    } catch(error) {
        console.error('Request failed:', error)
    }
}

main();