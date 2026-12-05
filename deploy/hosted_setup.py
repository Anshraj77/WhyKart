"""Create separate credentials and settings for the hosted demo."""

import argparse
from ipaddress import IPv4Address
import os
from pathlib import Path
import re
from secrets import token_hex


ROOT = Path(__file__).resolve().parents[1]
DNS_HOST = re.compile(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', required=True, help='HTTPS hostname, without a scheme or port')
    parser.add_argument('--tls-directory', required=True, type=Path)
    parser.add_argument('--bind-ip', default='0.0.0.0', type=IPv4Address)
    parser.add_argument('--https-port', default=443, type=int)
    parser.add_argument('--env-file', type=Path, default=ROOT / 'data/local/hosting/.env')
    args = parser.parse_args()

    if not DNS_HOST.fullmatch(args.host) or not 1 <= args.https_port <= 65535:
        parser.error('Use a lowercase DNS hostname and a port between 1 and 65535.')
    directory = args.tls_directory.resolve()
    if not all((directory / file).is_file() for file in ('fullchain.pem', 'privkey.pem')):
        parser.error('The TLS directory must contain fullchain.pem and privkey.pem.')
    location = directory.as_posix()
    if any(character in location for character in "'\r\n"):
        parser.error('Use a TLS directory path without quotes or line breaks.')

    path = args.env_file.resolve()
    if not path.is_relative_to((ROOT / 'data/local').resolve()):
        parser.error('Place the hosted settings file inside the ignored data/local directory.')
    path.parent.mkdir(parents=True, exist_ok=True)
    settings = {name: token_hex(32) for name in ('POSTGRES_PASSWORD', 'WHYKART_DB_PASSWORD', 'REDIS_PASSWORD', 'SECRET_KEY')}
    settings.update(WHYKART_PUBLIC_HOST=args.host, WHYKART_TLS_DIR=f"'{location}'",
                    WHYKART_BIND_IP=str(args.bind_ip), WHYKART_HTTPS_PORT=str(args.https_port))
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        parser.exit(1, f'Hosted settings already exist at {path.relative_to(ROOT)}. Reuse the generated secrets when updating settings.\n')
    with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as file:
        file.writelines(f'{name}={value}\n' for name, value in settings.items())
    print(f'Created ignored hosted settings at {path.relative_to(ROOT)}.')


if __name__ == '__main__':
    main()
