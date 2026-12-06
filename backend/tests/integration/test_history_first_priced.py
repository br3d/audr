"""AUD-998: GET /history/first-priced — "asset first priced" chart annotations."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from audr.portfolio.history_query import FIRST_PRICED_MIN_USD, query_first_priced_events
from tests.integration.test_history import (
    _insert_asset,
    _insert_snapshot,
    _insert_valuation_line,
    _insert_wallet,
)

pytestmark = [pytest.mark.anyio, pytest.mark.integration]


@pytest.fixture
async def _clean_owner(
    db_session_factory: async_sessionmaker[AsyncSession],
    test_secret_key: str,
) -> None:
    async with db_session_factory() as session:
        async with session.begin():
            await session.execute(sa.text("DELETE FROM session"))
            await session.execute(sa.text("DELETE FROM login_attempt"))
            await session.execute(sa.text("DELETE FROM owner"))


async def _line(db, sid, wid, aid, price, value):
    await _insert_valuation_line(
        db,
        snapshot_id=sid,
        wallet_id=wid,
        asset_id=aid,
        price_usd=price,
        value_usd=value,
    )


async def test_first_priced_event_reports_value_added(db_session: AsyncSession) -> None:
    w1 = await _insert_wallet(db_session, "0xaaaa000000000000000000000000000000000011")
    w2 = await _insert_wallet(db_session, "0xaaaa000000000000000000000000000000000012")
    lit = await _insert_asset(
        db_session, token_address="0xbbbb000000000000000000000000000000000011", symbol="LIT"
    )
    t0 = datetime.now(tz=UTC) - timedelta(hours=3)
    s1 = await _insert_snapshot(db_session, snapshotted_at=t0)
    s2 = await _insert_snapshot(db_session, snapshotted_at=t0 + timedelta(hours=1))
    s3 = await _insert_snapshot(db_session, snapshotted_at=t0 + timedelta(hours=2))
    await _line(db_session, s1, w1, lit, None, None)
    await _line(db_session, s2, w1, lit, "2", "40000")
    await _line(db_session, s2, w2, lit, "2", "26000")
    await _line(db_session, s3, w1, lit, "2", "40000")

    events = await query_first_priced_events(db_session, period="24h")

    assert len(events) == 1
    ev = events[0]
    assert ev.asset_id == lit
    assert ev.symbol == "LIT"
    assert ev.at == t0 + timedelta(hours=1)
    assert ev.value_usd_added == Decimal("66000")


async def test_flapping_price_is_not_a_second_first_pricing(db_session: AsyncSession) -> None:
    w = await _insert_wallet(db_session, "0xaaaa000000000000000000000000000000000013")
    a = await _insert_asset(db_session, token_address="0xbbbb000000000000000000000000000000000013")
    t0 = datetime.now(tz=UTC) - timedelta(hours=5)
    for i, price in enumerate(["1", None, "1"]):
        s = await _insert_snapshot(db_session, snapshotted_at=t0 + timedelta(hours=i))
        await _line(db_session, s, w, a, price, "1000" if price else None)
    # priced at the very first snapshot -> never unpriced before -> no event at all
    assert await query_first_priced_events(db_session, period="24h") == []


async def test_dust_and_excluded_are_skipped(db_session: AsyncSession) -> None:
    w = await _insert_wallet(db_session, "0xaaaa000000000000000000000000000000000014")
    dust = await _insert_asset(
        db_session, token_address="0xbbbb000000000000000000000000000000000014"
    )
    excl = await _insert_asset(
        db_session, token_address="0xbbbb000000000000000000000000000000000015"
    )
    await db_session.execute(
        sa.text("UPDATE asset SET excluded = true WHERE id = :i"), {"i": str(excl)}
    )
    t0 = datetime.now(tz=UTC) - timedelta(hours=3)
    s1 = await _insert_snapshot(db_session, snapshotted_at=t0)
    s2 = await _insert_snapshot(db_session, snapshotted_at=t0 + timedelta(hours=1))
    for a in (dust, excl):
        await _line(db_session, s1, w, a, None, None)
    await _line(db_session, s2, w, dust, "0.01", str(FIRST_PRICED_MIN_USD - 1))
    await _line(db_session, s2, w, excl, "5", "9999")
    assert await query_first_priced_events(db_session, period="24h") == []


async def test_period_filter_and_unpublished_ignored(db_session: AsyncSession) -> None:
    w = await _insert_wallet(db_session, "0xaaaa000000000000000000000000000000000016")
    a = await _insert_asset(db_session, token_address="0xbbbb000000000000000000000000000000000016")
    now = datetime.now(tz=UTC)
    s1 = await _insert_snapshot(db_session, snapshotted_at=now - timedelta(days=40))
    s2 = await _insert_snapshot(db_session, snapshotted_at=now - timedelta(days=39))
    await _line(db_session, s1, w, a, None, None)
    await _line(db_session, s2, w, a, "1", "500")
    assert await query_first_priced_events(db_session, period="7d") == []
    assert len(await query_first_priced_events(db_session, period="all")) == 1


async def test_endpoint_shape(_clean_owner, seeded_client) -> None:
    client, _csrf = seeded_client
    r = await client.get("/api/v1/history/first-priced", params={"period": "all"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["period"] == "all"
    assert isinstance(body["events"], list)
    r = await client.get("/api/v1/history/first-priced", params={"period": "3y"})
    assert r.status_code == 422
