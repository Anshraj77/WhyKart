"""Add persistent shopper accounts and revocable sessions."""

from alembic import op


revision = '0005_accounts'
down_revision = '0004_product_launch'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('''CREATE TABLE shopper_accounts (
        shopper_id text PRIMARY KEY REFERENCES demo_shoppers(id),
        username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,23}$'),
        password_hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
    )''')
    op.execute('''CREATE TABLE shopper_sessions (
        token_hash text PRIMARY KEY,
        shopper_id text NOT NULL REFERENCES shopper_accounts(shopper_id) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL
    )''')
    op.execute('CREATE INDEX shopper_sessions_expiry_idx ON shopper_sessions (expires_at)')


def downgrade():
    op.drop_table('shopper_sessions')
    op.drop_table('shopper_accounts')
