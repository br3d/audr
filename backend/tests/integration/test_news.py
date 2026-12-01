"""Integration tests for GET /api/v1/assets/{asset_id}/news (AUD-308)."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
async def _clean_tables(
    db_session_factory: async_sessionmaker[AsyncSession],
    test_secret_key: str,
) -> AsyncIterator[None]:
    # Before AND after: a module that ends with articles still in `asset_news`
    # breaks the next module's bare `DELETE FROM asset` on the FK.
    async def _wipe() -> None:
        async with db_session_factory() as session:
            async with session.begin():
                await session.execute(text("DELETE FROM asset_news"))
                await session.execute(text("DELETE FROM asset"))
                await session.execute(text("DELETE FROM session"))
                await session.execute(text("DELETE FROM login_attempt"))
                await session.execute(text("DELETE FROM owner"))

    await _wipe()
    yield
    await _wipe()


async def _seed_asset(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    symbol: str = "WETH",
) -> str:
    asset_id = str(uuid.uuid4())
    async with db_session_factory() as session:
        async with session.begin():
            await session.execute(
                text(
                    """
                    INSERT INTO asset (id, token_address, symbol, name, decimals, source)
                    VALUES (:id, :addr, :sym, :name, 18, 'manual')
                    """
                ),
                {
                    "id": asset_id,
                    "addr": "0x" + uuid.uuid4().hex[:40],
                    "sym": symbol,
                    "name": f"{symbol} Token",
                },
            )
    return asset_id


async def _seed_news(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    asset_id: str,
    external_id: str,
    title: str,
    published_at: str,
) -> None:
    async with db_session_factory() as session:
        async with session.begin():
            await session.execute(
                text(
                    """
                    INSERT INTO asset_news
                      (asset_id, source, external_id, title, url, news_site, published_at)
                    VALUES
                      (:asset_id, 'coingecko', :external_id, :title,
                       'https://example.com/' || :external_id, 'Example', :published_at)
                    """
                ),
                {
                    "asset_id": asset_id,
                    "external_id": external_id,
                    "title": title,
                    "published_at": published_at,
                },
            )


async def test_returns_news_newest_first(
    seeded_client,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    client, _csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    await _seed_news(
        db_session_factory,
        asset_id=asset_id,
        external_id="older",
        title="Older article",
        published_at="2026-01-01T00:00:00Z",
    )
    await _seed_news(
        db_session_factory,
        asset_id=asset_id,
        external_id="newer",
        title="Newer article",
        published_at="2026-06-01T00:00:00Z",
    )

    r = await client.get(f"/api/v1/assets/{asset_id}/news")
    assert r.status_code == 200
    body = r.json()
    assert body["asset_id"] == asset_id
    assert body["total"] == 2
    assert [item["title"] for item in body["news"]] == ["Newer article", "Older article"]


async def test_only_returns_news_for_requested_asset(
    seeded_client,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    client, _csrf = seeded_client
    asset_a = await _seed_asset(db_session_factory, symbol="WETH")
    asset_b = await _seed_asset(db_session_factory, symbol="UNI")
    await _seed_news(
        db_session_factory,
        asset_id=asset_a,
        external_id="a1",
        title="WETH news",
        published_at="2026-01-01T00:00:00Z",
    )
    await _seed_news(
        db_session_factory,
        asset_id=asset_b,
        external_id="b1",
        title="UNI news",
        published_at="2026-01-01T00:00:00Z",
    )

    r = await client.get(f"/api/v1/assets/{asset_a}/news")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["news"][0]["title"] == "WETH news"


async def test_pagination(
    seeded_client,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    client, _csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    for i in range(3):
        await _seed_news(
            db_session_factory,
            asset_id=asset_id,
            external_id=f"n{i}",
            title=f"Article {i}",
            published_at=f"2026-01-0{i + 1}T00:00:00Z",
        )

    r = await client.get(f"/api/v1/assets/{asset_id}/news", params={"limit": 1, "offset": 1})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 3
    assert body["limit"] == 1
    assert body["offset"] == 1
    assert len(body["news"]) == 1
    # offset 1, newest-first -> the middle article by published_at
    assert body["news"][0]["title"] == "Article 1"


async def test_unknown_asset_returns_404(seeded_client) -> None:
    client, _csrf = seeded_client
    r = await client.get(f"/api/v1/assets/{uuid.uuid4()}/news")
    assert r.status_code == 404


async def test_invalid_asset_id_returns_400(seeded_client) -> None:
    client, _csrf = seeded_client
    r = await client.get("/api/v1/assets/not-a-uuid/news")
    assert r.status_code == 400


async def test_requires_session(
    seeded_client,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    client, _csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    unauth = client
    unauth.cookies.clear()
    r = await unauth.get(f"/api/v1/assets/{asset_id}/news")
    assert r.status_code == 401


# --- LLM significance gate fields (AUD-658 writes them, AUD-743 exposes them) ---


async def _seed_analyzed_news(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    asset_id: str,
    external_id: str,
    summary: str,
    importance: int,
) -> None:
    async with db_session_factory() as session:
        async with session.begin():
            await session.execute(
                text(
                    """
                    INSERT INTO asset_news
                      (asset_id, source, external_id, title, url, news_site,
                       published_at, summary, importance)
                    VALUES
                      (:asset_id, 'gdelt', :external_id, 'Analyzed article',
                       'https://example.com/' || :external_id, 'Example',
                       '2026-05-01T00:00:00Z', :summary, :importance)
                    """
                ),
                {
                    "asset_id": asset_id,
                    "external_id": external_id,
                    "summary": summary,
                    "importance": importance,
                },
            )


async def test_returns_summary_and_importance_when_set(
    seeded_client,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    client, _csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    await _seed_analyzed_news(
        db_session_factory,
        asset_id=asset_id,
        external_id="analyzed",
        summary="The protocol was exploited for $10M.",
        importance=85,
    )

    r = await client.get(f"/api/v1/assets/{asset_id}/news")
    assert r.status_code == 200
    item = r.json()["news"][0]
    assert item["summary"] == "The protocol was exploited for $10M."
    assert item["importance"] == 85


async def test_summary_and_importance_are_null_for_unanalyzed_news(
    seeded_client,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Gate off (or failed open) means no summary — the fields must still be
    present and null rather than missing, so the UI renders neither."""
    client, _csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    await _seed_news(
        db_session_factory,
        asset_id=asset_id,
        external_id="plain",
        title="Plain article",
        published_at="2026-01-01T00:00:00Z",
    )

    r = await client.get(f"/api/v1/assets/{asset_id}/news")
    assert r.status_code == 200
    item = r.json()["news"][0]
    assert item["summary"] is None
    assert item["importance"] is None


# --- Read state (AUD-979) ---------------------------------------------------


async def _news_ids(
    db_session_factory: async_sessionmaker[AsyncSession], asset_id: str
) -> list[str]:
    async with db_session_factory() as session:
        rows = await session.execute(
            text("SELECT id FROM asset_news WHERE asset_id = :id ORDER BY published_at DESC"),
            {"id": asset_id},
        )
        return [str(r[0]) for r in rows]


async def test_new_articles_start_unread_and_are_counted(
    seeded_client, db_session_factory: async_sessionmaker[AsyncSession]
) -> None:
    client, _csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    for i in range(2):
        await _seed_news(
            db_session_factory,
            asset_id=asset_id,
            external_id=f"n{i}",
            title=f"T{i}",
            published_at=f"2026-01-0{i + 1}T00:00:00Z",
        )

    body = (await client.get(f"/api/v1/assets/{asset_id}/news")).json()
    assert body["unread_count"] == 2
    assert all(n["read_at"] is None for n in body["news"])


async def test_mark_one_read_is_idempotent(
    seeded_client, db_session_factory: async_sessionmaker[AsyncSession]
) -> None:
    client, csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    await _seed_news(
        db_session_factory,
        asset_id=asset_id,
        external_id="a",
        title="A",
        published_at="2026-01-01T00:00:00Z",
    )
    (news_id,) = await _news_ids(db_session_factory, asset_id)

    r1 = await client.post(f"/api/v1/news/{news_id}/read", headers={"x-csrf-token": csrf})
    assert r1.status_code == 200
    r2 = await client.post(f"/api/v1/news/{news_id}/read", headers={"x-csrf-token": csrf})
    assert r2.json()["read_at"] == r1.json()["read_at"]

    body = (await client.get(f"/api/v1/assets/{asset_id}/news")).json()
    assert body["unread_count"] == 0
    assert body["news"][0]["read_at"] == r1.json()["read_at"]


async def test_mark_one_read_requires_csrf_and_known_id(
    seeded_client, db_session_factory: async_sessionmaker[AsyncSession]
) -> None:
    client, csrf = seeded_client
    asset_id = await _seed_asset(db_session_factory)
    await _seed_news(
        db_session_factory,
        asset_id=asset_id,
        external_id="a",
        title="A",
        published_at="2026-01-01T00:00:00Z",
    )
    (news_id,) = await _news_ids(db_session_factory, asset_id)

    assert (await client.post(f"/api/v1/news/{news_id}/read")).status_code == 403
    missing = await client.post(f"/api/v1/news/{uuid.uuid4()}/read", headers={"x-csrf-token": csrf})
    assert missing.status_code == 404
    bad = await client.post("/api/v1/news/not-a-uuid/read", headers={"x-csrf-token": csrf})
    assert bad.status_code == 400


async def test_mark_all_read_touches_only_that_asset(
    seeded_client, db_session_factory: async_sessionmaker[AsyncSession]
) -> None:
    client, csrf = seeded_client
    weth = await _seed_asset(db_session_factory, symbol="WETH")
    uni = await _seed_asset(db_session_factory, symbol="UNI")
    for asset_id in (weth, uni):
        for i in range(2):
            await _seed_news(
                db_session_factory,
                asset_id=asset_id,
                external_id=f"n{i}",
                title=f"T{i}",
                published_at=f"2026-01-0{i + 1}T00:00:00Z",
            )

    r = await client.post(f"/api/v1/assets/{weth}/news/read-all", headers={"x-csrf-token": csrf})
    assert r.status_code == 200
    assert r.json()["marked"] == 2

    assert (await client.get(f"/api/v1/assets/{weth}/news")).json()["unread_count"] == 0
    assert (await client.get(f"/api/v1/assets/{uni}/news")).json()["unread_count"] == 2

    again = await client.post(
        f"/api/v1/assets/{weth}/news/read-all", headers={"x-csrf-token": csrf}
    )
    assert again.json()["marked"] == 0
    missing = await client.post(
        f"/api/v1/assets/{uuid.uuid4()}/news/read-all", headers={"x-csrf-token": csrf}
    )
    assert missing.status_code == 404


async def test_a_changed_snapshot_item_is_new_again(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """A proposal moving active -> closed rewrites its title in place; the
    owner has not seen that change, so it must come back unread. A no-op
    re-poll must leave the read state alone."""
    from datetime import UTC, datetime

    from audr.jobs.news import _upsert_news

    asset_id = await _seed_asset(db_session_factory)
    kwargs = {
        "asset_id": uuid.UUID(asset_id),
        "source": "snapshot",
        "external_id": "p1",
        "url": "https://snapshot.box/p1",
        "news_site": "snapshot",
        "published_at": datetime.now(UTC),
    }

    async def upsert(title: str) -> None:
        async with db_session_factory() as session:
            async with session.begin():
                await _upsert_news(session, title=title, **kwargs)

    async def read_at() -> object:
        async with db_session_factory() as session:
            return (await session.execute(text("SELECT read_at FROM asset_news"))).scalar_one()

    async def mark_read() -> None:
        async with db_session_factory() as session:
            async with session.begin():
                await session.execute(text("UPDATE asset_news SET read_at = now()"))

    await upsert("[active] Vote")
    await mark_read()
    await upsert("[active] Vote")
    assert await read_at() is not None
    await upsert("[closed] Vote")
    assert await read_at() is None
