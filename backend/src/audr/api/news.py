"""FastAPI routes for per-asset news (AUD-308 / AUD-301).

GET /api/v1/assets/{asset_id}/news
  Returns a paginated list of cached news articles linked to the given
  asset, newest first. Articles are populated by the NEWS_REFRESH background
  job (audr.jobs.news) — this endpoint only ever reads the cache. Each card
  also carries the asset's unread count (AUD-979).

POST /api/v1/news/{news_id}/read
  Marks one headline read (idempotent — re-marking is a no-op, not an error).
  The UI calls it when the article is opened and from the "Mark read" button.

POST /api/v1/assets/{asset_id}/news/read-all
  Marks every unread headline of one asset read ("Mark all read" on a card).
"""

from __future__ import annotations

import uuid
from typing import Annotated

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException
from fastapi import status as http_status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from audr.api.auth import ReadPrincipal, _require_csrf, _require_read_auth
from audr.auth.models import Session
from audr.db import get_db

router = APIRouter(prefix="/api/v1")

_MAX_LIMIT = 100
_DEFAULT_LIMIT = 20


class AssetNewsItem(BaseModel):
    id: str
    source: str
    title: str
    url: str
    news_site: str
    thumbnail_url: str | None
    published_at: str
    fetched_at: str
    # Written only by the LLM significance gate (AUD-658) and only for
    # articles it actually classified: null for everything ingested with the
    # gate off, or failed open past it (AUD-743).
    summary: str | None = None
    importance: int | None = None
    # NULL = unread ("New" in the UI). Articles ingested before migration 0045
    # were backfilled as read (AUD-979).
    read_at: str | None = None


class AssetNewsResponse(BaseModel):
    asset_id: str
    total: int
    unread_count: int = 0
    limit: int
    offset: int
    news: list[AssetNewsItem]


@router.get("/assets/{asset_id}/news", response_model=AssetNewsResponse)
async def get_asset_news(
    asset_id: str,
    _auth: Annotated[ReadPrincipal, Depends(_require_read_auth)],
    db: AsyncSession = Depends(get_db),
    limit: int = _DEFAULT_LIMIT,
    offset: int = 0,
) -> AssetNewsResponse:
    """Return cached news articles for *asset_id*, newest first."""
    if not 1 <= limit <= _MAX_LIMIT:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"limit must be between 1 and {_MAX_LIMIT}",
        )
    if offset < 0:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="offset must be >= 0",
        )
    try:
        asset_uuid = uuid.UUID(asset_id)
    except ValueError as exc:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="asset_id is not a valid UUID",
        ) from exc

    await _require_asset(db, asset_uuid)

    count_row = await db.execute(
        sa.text("SELECT COUNT(*) FROM asset_news WHERE asset_id = :id"),
        {"id": str(asset_uuid)},
    )
    total = count_row.scalar_one()
    unread_count = (
        await db.execute(
            sa.text("SELECT COUNT(*) FROM asset_news WHERE asset_id = :id AND read_at IS NULL"),
            {"id": str(asset_uuid)},
        )
    ).scalar_one()

    rows = await db.execute(
        sa.text(
            """
            SELECT id, source, title, url, news_site, thumbnail_url,
                   published_at, fetched_at, summary, importance, read_at
            FROM asset_news
            WHERE asset_id = :id
            ORDER BY published_at DESC
            LIMIT :limit OFFSET :offset
            """
        ),
        {"id": str(asset_uuid), "limit": limit, "offset": offset},
    )

    news = [
        AssetNewsItem(
            id=str(row[0]),
            source=str(row[1]),
            title=str(row[2]),
            url=str(row[3]),
            news_site=str(row[4]),
            thumbnail_url=row[5],
            published_at=row[6].isoformat(),
            fetched_at=row[7].isoformat(),
            summary=row[8],
            importance=row[9],
            read_at=row[10].isoformat() if row[10] is not None else None,
        )
        for row in rows.fetchall()
    ]

    return AssetNewsResponse(
        asset_id=str(asset_uuid),
        total=total,
        unread_count=unread_count,
        limit=limit,
        offset=offset,
        news=news,
    )


class NewsReadResponse(BaseModel):
    id: str
    read_at: str


class NewsReadAllResponse(BaseModel):
    asset_id: str
    marked: int


def _parse_uuid(value: str, name: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"{name} is not a valid UUID",
        ) from exc


async def _require_asset(db: AsyncSession, asset_uuid: uuid.UUID) -> None:
    exists = await db.execute(
        sa.text("SELECT 1 FROM asset WHERE id = :id"), {"id": str(asset_uuid)}
    )
    if exists.first() is None:
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="asset not found")


@router.post("/news/{news_id}/read", response_model=NewsReadResponse)
async def mark_news_read(
    news_id: str,
    _session: Annotated[Session, Depends(_require_csrf)],
    db: AsyncSession = Depends(get_db),
) -> NewsReadResponse:
    """Mark one headline read. Idempotent: re-marking keeps the first read_at."""
    news_uuid = _parse_uuid(news_id, "news_id")
    row = (
        await db.execute(
            sa.text(
                """
                UPDATE asset_news
                SET read_at = COALESCE(read_at, now())
                WHERE id = :id
                RETURNING read_at
                """
            ),
            {"id": str(news_uuid)},
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="news not found")
    await db.commit()
    return NewsReadResponse(id=str(news_uuid), read_at=row[0].isoformat())


@router.post("/assets/{asset_id}/news/read-all", response_model=NewsReadAllResponse)
async def mark_asset_news_read(
    asset_id: str,
    _session: Annotated[Session, Depends(_require_csrf)],
    db: AsyncSession = Depends(get_db),
) -> NewsReadAllResponse:
    """Mark every unread headline of *asset_id* read; returns how many changed."""
    asset_uuid = _parse_uuid(asset_id, "asset_id")
    await _require_asset(db, asset_uuid)
    marked = (
        await db.execute(
            sa.text(
                """
                WITH marked AS (
                  UPDATE asset_news SET read_at = now()
                  WHERE asset_id = :id AND read_at IS NULL
                  RETURNING 1
                )
                SELECT COUNT(*) FROM marked
                """
            ),
            {"id": str(asset_uuid)},
        )
    ).scalar_one()
    await db.commit()
    return NewsReadAllResponse(asset_id=str(asset_uuid), marked=marked)
