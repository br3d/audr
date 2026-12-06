"""Contract-stub data fixes (AUD-990).

* `history_point.has_gap` is true only for stale / partial / unknown quality.
  Quality `gaps` (confirmed-unpriced dust only) is a real total (AUD-361), so
  existing `gaps` points stop being flagged as an underestimate. The per-point
  `quality` column is untouched.
* The legacy Kyber contract 0xdd974d5c… was shown as KNC; the catalog lists it
  under the live token's symbol. Relabel it KNCL.

Revision ID: 0046
Revises: 0045
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0046"
down_revision: str | None = "0045"
branch_labels: None = None
depends_on: None = None

_KNCL = "0xdd974d5c2e2928dea5f71b9825b8b646686bd200"


def upgrade() -> None:
    op.execute("UPDATE history_point SET has_gap = false WHERE quality = 'gaps' AND has_gap")
    op.get_bind().execute(
        sa.text(
            "UPDATE asset SET symbol = 'KNCL', name = 'Kyber Network Crystal Legacy', "
            "updated_at = now() WHERE lower(token_address) = :addr"
        ),
        {"addr": _KNCL},
    )


def downgrade() -> None:
    # Data fix; the previous (incorrect) flags are not worth restoring.
    pass
