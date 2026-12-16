from pathlib import Path
import json, csv, shutil

def main():
    shutil.copy('./node_modules/cytoscape/dist/cytoscape.esm.min.mjs', './public/dist/cytoscape.esm.min.mjs')

    files = []

    for file in Path('data2').iterdir():
        if not str(file).endswith('.csv'):
            continue
        with file.open('r') as fp:
            rows = csv.DictReader(fp)
            for row in rows:
                new_row = dict()
                for key, value in row.items():
                    if not key:
                        continue
                    key = key.replace('\uFEFF', '')
                    value = value.replace('\uFEFF', '')
                    new_row[key] = value
                new_row['file_name'] = file.name
                files.append(new_row)

    with (Path('public') / 'data.json').open('w') as fp:
        json.dump(files, fp)

    print(f'Wrote {len(files)} file(s)')

if __name__ == '__main__':
    main()