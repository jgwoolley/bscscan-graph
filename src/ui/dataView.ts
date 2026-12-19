import { formatDateTime } from "../analysis/time";
import type { ViewContext, ViewModule } from "../app/context";
import type { Store } from "../app/store";
import { assetSymbol } from "../utils";
import { spanChart, type Span } from "./charts";
import { button, el, render } from "./dom";

export type DataActions = {
    addFiles: (files: File[]) => void,
    clearUploads: () => void,
};

/** Loading data: the drop zone, what each loaded file covers, and the parser's messages. */
export function createDataView(store: Store, actions: DataActions) {
    const input = el('input', { type: 'file', id: 'csv-upload', accept: '.csv,text/csv', multiple: true });
    const dropzone = el('label.dropzone', { for: 'csv-upload' },
        el('strong', 'Drop BscScan CSV exports here'),
        el('span', 'or click to choose files'),
        input);
    const messages = el('ul.messages');
    const clearButton = button('Remove uploaded files', () => actions.clearUploads(), 'quiet');
    const coverage = el('div');
    const element = el('section.view',
        el('div.card',
            el('h2', 'Add data'),
            el('p.secondary', 'Advanced filter exports with "Date Time (UTC)" shown, or token page exports. Files are read in your browser and never sent anywhere. Transfers that appear in several files are counted once.'),
            dropzone,
            el('div.actions', clearButton),
            messages,
        ),
        el('div.card', el('h2', 'Loaded files'), coverage),
    );

    input.addEventListener('change', () => {
        actions.addFiles([...input.files ?? []]);
        input.value = '';
    });
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'copy';
        }
        dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', (e) => {
        if (!dropzone.contains(e.relatedTarget as Node | null)) {
            dropzone.classList.remove('dragover');
        }
    });
    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        actions.addFiles([...e.dataTransfer?.files ?? []]);
    });
    // A file dropped outside the zone would otherwise replace the page with the CSV.
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());

    const view: ViewModule & { message: (text: string, kind?: 'info' | 'warning') => void, clearMessages: () => void } = {
        element,
        message(text, kind = 'info') {
            messages.appendChild(el(`li${kind === 'warning' ? '.warning' : ''}`, kind === 'warning' ? `⚠ ${text}` : text));
        },
        clearMessages() {
            messages.replaceChildren();
        },
        render(ctx: ViewContext) {
            const { dataset } = store.state;
            clearButton.hidden = dataset.uploadedRowsByFile.size === 0;
            const byFile = new Map<string, { count: number, start: number, end: number, assets: Set<string>, source: 'bundled' | 'uploaded' }>();
            for (const tx of ctx.all) {
                const name = tx.file_name.replace(/^upload: /, '');
                const time = tx["Date Time (UTC)"].getTime();
                let entry = byFile.get(name);
                if (!entry) {
                    entry = { count: 0, start: time, end: time, assets: new Set(), source: tx.file_name.startsWith('upload: ') ? 'uploaded' : 'bundled' };
                    byFile.set(name, entry);
                }
                entry.count++;
                entry.start = Math.min(entry.start, time);
                entry.end = Math.max(entry.end, time);
                entry.assets.add(tx.Asset);
            }
            const files = [...byFile].sort((a, b) => a[1].start - b[1].start);
            if (files.length === 0) {
                render(coverage, el('p.empty', 'No data loaded yet.'));
                return;
            }
            const spans: Span[] = files.map(([name, f]) => ({ label: name, start: f.start, end: f.end, count: f.count, note: `${f.source}; ${[...f.assets].map(assetSymbol).join(', ')}` }));
            const domain: [number, number] = [Math.min(...spans.map(s => s.start)), Math.max(...spans.map(s => s.end))];
            render(coverage,
                el('p.secondary', `${files.length} files, ${ctx.all.length.toLocaleString()} transactions after removing duplicates. A gap between bars is a period no export covers.`),
                spanChart({ title: 'What each file covers', spans, domain }),
                el('div.table-scroll', el('table.data-table.file-list',
                    el('thead', el('tr', el('th', 'File'), el('th', 'Source'), el('th.num', 'Transactions'), el('th', 'From (UTC)'), el('th', 'To (UTC)'), el('th', 'Assets'))),
                    el('tbody', ...files.map(([name, f]) => el('tr',
                        el('td.mono.nowrap', name),
                        el('td', f.source),
                        el('td.num', String(f.count)),
                        el('td.nowrap', formatDateTime(f.start, { seconds: true })),
                        el('td.nowrap', formatDateTime(f.end, { seconds: true })),
                        el('td', [...f.assets].slice(0, 6).map(assetSymbol).join(', ') + (f.assets.size > 6 ? ` and ${f.assets.size - 6} more` : '')),
                    ))),
                )),
            );
        },
    };
    return view;
}
