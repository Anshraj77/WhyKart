"""Store demo sessions, carts, interaction events and feed snapshots."""

from alembic import op

revision = '0002_demo'
down_revision = '0001_catalog'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('''CREATE TABLE demo_shoppers (
        id text PRIMARY KEY, regular jsonb NOT NULL DEFAULT '{}', gift jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
    )''')
    op.execute('''CREATE TABLE demo_cart (
        session_id text NOT NULL REFERENCES demo_shoppers(id),
        product_id bigint NOT NULL REFERENCES products(id),
        PRIMARY KEY (session_id, product_id)
    )''')
    op.execute('''CREATE TABLE interaction_events (
        event_id uuid PRIMARY KEY, session_id text NOT NULL REFERENCES demo_shoppers(id),
        product_id bigint NOT NULL REFERENCES products(id),
        event_type text NOT NULL CHECK (event_type IN
          ('impression','view','dwell','click','cart_add','demo_purchase','skip')),
        occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
        browsing_context text NOT NULL CHECK (browsing_context IN ('regular','gift')),
        gift_profile_id text NOT NULL DEFAULT '', dwell_ms integer,
        CHECK ((browsing_context = 'regular') = (gift_profile_id = '')),
        CHECK ((event_type = 'dwell' AND dwell_ms IS NOT NULL AND dwell_ms BETWEEN 0 AND 1800000)
            OR (event_type <> 'dwell' AND dwell_ms IS NULL))
    )''')
    op.execute('CREATE INDEX interaction_events_context_time_idx ON interaction_events (browsing_context, occurred_at)')
    op.execute('CREATE INDEX interaction_events_session_product_step_idx ON interaction_events (session_id, product_id, browsing_context, event_type, occurred_at)')
    op.execute('CREATE INDEX interaction_events_scope_time_idx ON interaction_events (session_id, gift_profile_id, occurred_at DESC)')
    op.execute('''CREATE VIEW eligible_training_events AS
        SELECT event_id, session_id, product_id, event_type, occurred_at
        FROM interaction_events WHERE browsing_context='regular'
    ''')
    op.execute('''CREATE TABLE scope_versions (
        session_id text NOT NULL REFERENCES demo_shoppers(id), scope text NOT NULL,
        revision bigint NOT NULL, PRIMARY KEY(session_id, scope)
    )''')
    op.execute('''CREATE TABLE feed_snapshots (
        id text PRIMARY KEY, session_id text NOT NULL REFERENCES demo_shoppers(id),
        scope text NOT NULL, profile_revision bigint NOT NULL, cache_key text NOT NULL UNIQUE,
        pages jsonb NOT NULL, expires_at timestamptz NOT NULL
    )''')
    op.execute('CREATE INDEX feed_snapshots_expiry_idx ON feed_snapshots (expires_at)')


def downgrade():
    op.execute('DROP VIEW eligible_training_events')
    for table in ('feed_snapshots', 'scope_versions', 'interaction_events', 'demo_cart', 'demo_shoppers'):
        op.drop_table(table)
