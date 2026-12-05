"""Create local WhyKart credentials and prepare the approved catalog seed."""

import argparse
import os
from pathlib import Path
from secrets import token_hex
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / 'Downloads' / '2020-Apr.csv'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args()
    source = args.source / '2020-Apr.csv' if args.source.is_dir() else args.source
    seed = ROOT / 'data/local/catalog.jsonl'
    if not seed.is_file():
        subprocess.run([sys.executable, '-B', '-m', 'backend.catalog_sample', '--source', os.fspath(source.resolve())],
                       cwd=ROOT, check=True)
    values = {name: token_hex(24) for name in ('POSTGRES_PASSWORD', 'WHYKART_DB_PASSWORD', 'REDIS_PASSWORD', 'SECRET_KEY')}
    try:
        fd = os.open(ROOT / '.env', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w', encoding='ascii', newline='\n') as file:
            file.writelines(f'{name}={value}\n' for name, value in values.items())
    except FileExistsError:
        print('Using the existing .env file.')
    else:
        print('Created ignored local credentials in .env.')
    print('Catalog seed is available. Run docker compose up --build.')


if __name__ == '__main__':
    main()
