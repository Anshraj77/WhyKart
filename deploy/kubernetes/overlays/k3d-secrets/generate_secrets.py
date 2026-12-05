"""Create local Kustomize Secret inputs and preserve existing credentials."""

from pathlib import Path
from secrets import token_hex


REQUIRED_FILES = ("postgres.env", "app.env", "pgbouncer.env", "userlist.txt", "redis.env", "users.acl")


def main() -> None:
    directory = Path(__file__).resolve().parent / ".local"
    try:
        directory.mkdir(mode=0o700)
    except FileExistsError:
        if not all((directory / name).is_file() for name in REQUIRED_FILES):
            raise SystemExit("Existing local secret files are incomplete. Restore them before retrying.")
        print("Reusing existing local secret files.")
        return

    admin, database, redis, signing = (token_hex(32) for _ in range(4))
    files = {
        "postgres.env": [f"POSTGRES_PASSWORD={admin}", f"WHYKART_DB_PASSWORD={database}"],
        "app.env": [
            f"DATABASE_URL=postgresql+psycopg://whykart:{database}@pgbouncer:6432/whykart",
            f"DIRECT_DATABASE_URL=postgresql+psycopg://whykart:{database}@postgres:5432/whykart",
            f"REDIS_URL=redis://:{redis}@redis:6379/0",
            f"SECRET_KEY={signing}",
        ],
        "pgbouncer.env": [f"PGPASSWORD={database}"],
        "userlist.txt": [f'"whykart" "{database}"'],
        "redis.env": [f"REDISCLI_AUTH={redis}"],
        "users.acl": [f"user default on >{redis} ~* &* +@all"],
    }
    for name, lines in files.items():
        with (directory / name).open("x", encoding="utf-8", newline="\n") as file:
            file.write("\n".join(lines) + "\n")
    print("Generated local secret files under the ignored .local directory.")


if __name__ == "__main__":
    main()
