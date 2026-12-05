"""Allow manufacturer-sourced launch details alongside the historical catalog."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = "0004_product_launch"
down_revision = "0003_checkout"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("products", sa.Column("launch_details", JSONB))


def downgrade():
    op.drop_column("products", "launch_details")
