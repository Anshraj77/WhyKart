"""Create the catalog with durable source identifiers and price provenance."""

from alembic import op
import sqlalchemy as sa


revision = "0001_catalog"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "products",
        sa.Column("id", sa.BigInteger, sa.Identity(), primary_key=True),
        sa.Column("source", sa.Text, nullable=False),
        sa.Column("source_file", sa.Text, nullable=False),
        sa.Column("source_product_id", sa.Text, nullable=False),
        sa.Column("category_id", sa.Text),
        sa.Column("category_code", sa.Text),
        sa.Column("brand", sa.Text),
        sa.Column("historical_price", sa.Numeric, nullable=False),
        sa.Column("price_observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("display_name", sa.Text, nullable=False),
        sa.Column("image_url", sa.Text),
        sa.Column("image_placeholder_label", sa.Text, nullable=False),
        sa.CheckConstraint(
            "historical_price >= 0 AND historical_price < 'Infinity'::numeric",
            name="products_finite_nonnegative_price",
        ),
        sa.UniqueConstraint("source", "source_product_id", name="products_source_identifier_key"),
    )
    op.create_index("products_category_id_idx", "products", ["category_id", "id"])


def downgrade() -> None:
    op.drop_table("products")
