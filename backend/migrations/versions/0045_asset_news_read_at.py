"""Read state for news headlines (AUD-979).

`asset_news.read_at` mirrors `news_alert.read_at`: NULL means "New", a
timestamp means the owner opened the article or marked it read. The UI keeps
read headlines on screen, dimmed, rather than hiding them.

Every article already in the table is backfilled as read. Without that, the
first page load after the deploy would label the whole 90-day retention window
"New", which is noise rather than news; only articles ingested from now on
start unread.

The partial index serves the per-asset unread count the News page shows on
every card.

Revision ID: 0045
Revises: 0044
Create Date: 2026-12-01
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0045"
down_revision: str | None = "0044"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    op.add_column("asset_news", sa.Column("read_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE asset_news SET read_at = now()")
    op.create_index(
        "ix_asset_news_unread",
        "asset_news",
        ["asset_id"],
        postgresql_where=sa.text("read_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_asset_news_unread", table_name="asset_news")
    op.drop_column("asset_news", "read_at")
