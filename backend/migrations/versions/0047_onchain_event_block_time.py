"""Add nullable onchain_event.block_time (AUD-994).

The Events API only exposed `indexed_at` (when we saw the log), which is not
when the transfer happened. `block_time` is the block's timestamp. NULL means
unknown (rows indexed before this migration, or the RPC could not give the
block) — the UI falls back to "indexed ..." and never invents a time.

Revision ID: 0047
Revises: 0046
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0047"
down_revision: str | None = "0046"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    op.add_column(
        "onchain_event", sa.Column("block_time", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("onchain_event", "block_time")
