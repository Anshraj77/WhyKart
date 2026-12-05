"""Keep demo checkout totals and confirmations across reloads."""

from alembic import op


revision = '0003_checkout'
down_revision = '0002_demo'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('''CREATE TABLE demo_orders (
        id uuid PRIMARY KEY,
        session_id text NOT NULL REFERENCES demo_shoppers(id),
        gift_profile_id text NOT NULL,
        status text NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled')),
        items jsonb NOT NULL,
        amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        paid_at timestamptz,
        CHECK ((status = 'paid') = (paid_at IS NOT NULL))
    )''')
    op.execute("CREATE UNIQUE INDEX demo_orders_pending_idx ON demo_orders (session_id) WHERE status = 'pending'")


def downgrade():
    op.drop_table('demo_orders')
