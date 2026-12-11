"""Per-wallet token-discovery coverage (AUD-990).

The ``discovery_coverage`` table is not written by any code path, so coverage
is derived from what *is* recorded: the newest non-cancelled ``discovery``
``job_run`` that applies to the wallet (an unscoped run covers every wallet, a
scoped run carries ``params.wallet_id``) plus the pinned catalog size.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.ext.asyncio import AsyncSession

from audr.assets.catalog import get_latest_catalog_version


@dataclass(frozen=True)
class WalletDiscoveryCoverage:
    status: str  # "completed" | "running" | "partial"
    catalog_attempted: int | None
    catalog_total: int | None
    completed_at: datetime | None


_STATUS_MAP = {"completed": "completed", "pending": "running", "in_progress": "running"}


async def get_wallet_coverage(
    db: AsyncSession, wallet_ids: list[uuid.UUID]
) -> dict[uuid.UUID, WalletDiscoveryCoverage]:
    """Return coverage for each wallet that has had a discovery run; others are absent."""
    if not wallet_ids:
        return {}
    version = await get_latest_catalog_version(db)
    total = version.entry_count if version is not None else None
    out: dict[uuid.UUID, WalletDiscoveryCoverage] = {}
    for wid in wallet_ids:
        run = (
            await db.execute(
                sa.text(
                    "SELECT status, completed_at FROM job_run"
                    " WHERE kind = 'discovery' AND status <> 'cancelled'"
                    " AND (params ->> 'wallet_id' IS NULL"
                    "      OR params ->> 'wallet_id' = CAST(:wid AS text))"
                    " ORDER BY created_at DESC, id DESC LIMIT 1"
                ),
                {"wid": str(wid)},
            )
        ).first()
        if run is None:
            continue
        status = _STATUS_MAP.get(run[0], "partial")
        attempted: int | None = total
        if status != "completed":
            attempted = (
                await db.execute(
                    sa.text("SELECT count(*) FROM monitored_pair WHERE wallet_id = :wid"),
                    {"wid": str(wid)},
                )
            ).scalar_one()
        out[wid] = WalletDiscoveryCoverage(
            status=status,
            catalog_attempted=attempted,
            catalog_total=total,
            completed_at=run[1] if status == "completed" else None,
        )
    return out


async def latest_discovery_completed_at(db: AsyncSession) -> datetime | None:
    """Time of the newest completed discovery run, or None if none has completed."""
    result: datetime | None = (
        await db.execute(
            sa.text(
                "SELECT max(completed_at) FROM job_run"
                " WHERE kind = 'discovery' AND status = 'completed'"
            )
        )
    ).scalar_one()
    return result
