"""Add target_price and is_demo columns to journal_trades.

Revision ID: 0002_add_demo_and_target_fields
Revises: 0001_initial_schema
Create Date: 2026-12-14 11:00:00
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_add_demo_and_target_fields"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("journal_trades", sa.Column("target_price", sa.Float(), nullable=True))
    op.add_column(
        "journal_trades",
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("journal_trades", "is_demo")
    op.drop_column("journal_trades", "target_price")
