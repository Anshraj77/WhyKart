"""Run migrations over a direct PostgreSQL connection."""

import os

from alembic import context
from sqlalchemy import create_engine, pool


database_url = os.environ.get("DIRECT_DATABASE_URL") or os.environ.get("DATABASE_URL")
if not database_url:
    raise RuntimeError("Set DIRECT_DATABASE_URL before running migrations")

if context.is_offline_mode():
    context.configure(url=database_url, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_engine(database_url, poolclass=pool.NullPool)
    try:
        with engine.begin() as connection:
            # Serialize concurrent startups before Alembic reads its revision table.
            connection.exec_driver_sql("SELECT pg_advisory_xact_lock(1829574308)")
            context.configure(connection=connection)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()
