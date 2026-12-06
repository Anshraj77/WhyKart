"""Run migrations over a direct PostgreSQL connection."""

from alembic import context
from sqlalchemy import create_engine, pool

from backend.runtime import database_url

try:
    migration_url = database_url(direct=True)
except KeyError as error:
    raise RuntimeError("Set DIRECT_DATABASE_URL or DATABASE_URL_UNPOOLED before running migrations") from error

if context.is_offline_mode():
    context.configure(url=migration_url, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_engine(migration_url, poolclass=pool.NullPool, hide_parameters=True)
    try:
        with engine.begin() as connection:
            # Serialize concurrent startups before Alembic reads its revision table.
            connection.exec_driver_sql("SELECT pg_advisory_xact_lock(1829574308)")
            context.configure(connection=connection)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()
