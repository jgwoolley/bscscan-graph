from pathlib import Path
import json, csv, shutil

def main():
    in_path = Path('data')
    out_path = Path('public') / 'data.json'


    files = []
    for file in in_path.iterdir():
        if not str(file).endswith('.csv'):
            continue
        with file.open('r') as fp:
            rows = csv.DictReader(fp)
            for row in rows:
                new_row = dict()
                for key, value in row.items():
                    if not key:
                        continue
                    key = key.replace('\uFEFF', '').strip()
                    value = value.replace('\uFEFF', '').strip()
                    new_row[key] = value
                new_row['file_name'] = file.name
                files.append(new_row)

    with out_path.open('w') as fp:
        json.dump(files, fp)

    print(f'Parsed {len(files)} file(s) from {in_path} into {out_path}')

if __name__ == '__main__':
    main()