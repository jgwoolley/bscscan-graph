"""Merges every BscScan CSV export in data/ into public/data.json."""
from pathlib import Path
import csv
import json
import sys


def clean(text: str | None) -> str:
    return (text or '').replace('\uFEFF', '').strip()


def main():
    in_path = Path('data')
    out_path = Path('public') / 'data.json'

    if not in_path.is_dir():
        sys.exit(f'No {in_path}/ directory: put your BscScan CSV exports there.')

    csv_files = sorted(in_path.glob('*.csv'))
    rows = []
    for file in csv_files:
        with file.open('r', encoding='utf-8-sig', newline='') as fp:
            for row in csv.DictReader(fp):
                new_row = {clean(key): clean(value) for key, value in row.items() if key}
                new_row['file_name'] = file.name
                rows.append(new_row)

    with out_path.open('w', encoding='utf-8') as fp:
        json.dump(rows, fp)

    print(f'Parsed {len(rows)} row(s) from {len(csv_files)} file(s) in {in_path} into {out_path}')


if __name__ == '__main__':
    main()
