from pathlib import Path
import json

files = []

for file in (Path('public') / 'data').iterdir():
    files.append(str(file)[len('public/'):]) 

with (Path('public') / 'data.json').open('w') as fp:
    json.dump(files, fp)