"""First scan of a newly added wallet (AUD-1004).

A fresh install used to show an empty dashboard after "Add address" because
nothing was enqueued: ETH waited for the hourly balance_scan and tokens for the
daily discovery run. Adding a wallet now starts discovery -> balance_scan ->
quote_refresh (quote_refresh enqueues the valuation itself). These tests lock
in each hop and that the chain never piles up duplicate pending requests.
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from audr.api.app import app
from audr.db import get_db
from audr.jobs import __main__ as worker_main
from audr.jobs.store import (
    FIRST_SCAN_CHAIN,
    JobKind,
    continue_first_scan,
    enqueue_first_scan,
    enqueue_job,
)
from audr.wallets.service import add_wallet

_BASE = "http://test"
_V1 = "/api/v1"
_PASSWORD = "correct-horse-battery-staple-99"
_WALLET_A = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"

_CLEAN_ORDER = (
    "balance_observation",
    "discovery_coverage",
    "monitored_pair",
    "job_run",
    "wallet",
    "asset",
    "login_attempt",
    "session",
    "owner",
)


async def _wipe(db_session_factory: async_sessionmaker[AsyncSession]) -> None:
    async with db_session_factory() as session:
        async with session.begin():
            for tbl in _CLEAN_ORDER:
                await session.execute(text(f"DELETE FROM {tbl}"))  # noqa: S608 — tbl comes from the hardcoded _CLEAN_ORDER tuple above, not user input


@pytest.fixture(autouse=True)
async def _clean_tables(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> AsyncGenerator[None]:
    await _wipe(db_session_factory)
    yield
    await _wipe(db_session_factory)


async def _jobs(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> list[tuple[str, str, dict[str, Any] | None]]:
    async with db_session_factory() as session:
        rows = await session.execute(
            text("SELECT kind, status, params FROM job_run ORDER BY created_at, kind")
        )
        return [(r[0], r[1], r[2]) for r in rows]


@pytest.mark.integration
async def test_post_wallet_enqueues_first_scan_discovery(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async def _override() -> AsyncGenerator[AsyncSession]:
        async with db_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url=_BASE) as c:
            r = await c.post(f"{_V1}/setup", json={"password": _PASSWORD})
            assert r.status_code == 201, r.text
            csrf = r.json()["csrf_token"]
            r = await c.post(
                f"{_V1}/wallets",
                json={"address": _WALLET_A, "label": "A"},
                headers={"x-csrf-token": csrf},
            )
            assert r.status_code == 201, r.text
            wallet_id = r.json()["id"]
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert await _jobs(db_session_factory) == [
        ("discovery", "pending", {"wallet_id": wallet_id, "chain": FIRST_SCAN_CHAIN})
    ]


@pytest.mark.integration
async def test_chain_hops_discovery_to_balances_to_quotes(
    db_session_factory: async_sessionmaker[AsyncSession],
    test_secret_key: str,
) -> None:
    async with db_session_factory() as session:
        wallet = await add_wallet(session, address=_WALLET_A, label="A")
        discovery_run = await enqueue_first_scan(session, wallet_id=wallet.id)
        await session.commit()

        balance_run = await continue_first_scan(
            session, run_id=discovery_run, kind=JobKind.DISCOVERY
        )
        # A retried discovery step must not stack a second pending scan.
        again = await continue_first_scan(session, run_id=discovery_run, kind=JobKind.DISCOVERY)
        assert again == balance_run

        assert balance_run is not None
        quote_run = await continue_first_scan(
            session, run_id=balance_run, kind=JobKind.BALANCE_SCAN
        )
        assert quote_run is not None
        # quote_refresh is the last link: its own handler enqueues the valuation.
        last = await continue_first_scan(session, run_id=quote_run, kind=JobKind.QUOTE_REFRESH)
        assert last is None
        await session.commit()

    chain = {"wallet_id": str(wallet.id), "chain": FIRST_SCAN_CHAIN}
    assert sorted(await _jobs(db_session_factory), key=lambda j: j[0]) == [
        ("balance_scan", "pending", chain),
        ("discovery", "pending", chain),
        ("quote_refresh", "pending", None),
    ]


@pytest.mark.integration
async def test_chain_coalesces_onto_a_pending_global_quote_refresh(
    db_session_factory: async_sessionmaker[AsyncSession],
    test_secret_key: str,
) -> None:
    async with db_session_factory() as session:
        wallet = await add_wallet(session, address=_WALLET_A, label="A")
        queued = await enqueue_job(session, kind=JobKind.QUOTE_REFRESH)
        balance_run = await enqueue_job(
            session,
            kind=JobKind.BALANCE_SCAN,
            params={"wallet_id": str(wallet.id), "chain": FIRST_SCAN_CHAIN},
        )
        nxt = await continue_first_scan(session, run_id=balance_run, kind=JobKind.BALANCE_SCAN)
        assert nxt == queued


@pytest.mark.integration
async def test_unchained_runs_enqueue_nothing(
    db_session_factory: async_sessionmaker[AsyncSession],
    test_secret_key: str,
) -> None:
    """A plain "Refresh" click (no chain marker) keeps its old behaviour."""
    async with db_session_factory() as session:
        wallet = await add_wallet(session, address=_WALLET_A, label="A")
        scoped = await enqueue_job(
            session, kind=JobKind.DISCOVERY, params={"wallet_id": str(wallet.id)}
        )
        scheduled = await enqueue_job(session, kind=JobKind.BALANCE_SCAN)
        assert await continue_first_scan(session, run_id=scoped, kind=JobKind.DISCOVERY) is None
        assert (
            await continue_first_scan(session, run_id=scheduled, kind=JobKind.BALANCE_SCAN) is None
        )


@pytest.mark.integration
async def test_handle_discovery_continues_the_chain(
    db_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    test_secret_key: str,
) -> None:
    class _EmptyDiscoveryResult:
        candidates: list[Any] = []
        checkpoint: dict[str, Any] | None = None

    async def _fake_discover_tokens(_session: AsyncSession, **_kwargs: Any) -> Any:
        return _EmptyDiscoveryResult()

    monkeypatch.setattr(worker_main, "discover_tokens", _fake_discover_tokens)

    async with db_session_factory() as session:
        wallet = await add_wallet(session, address=_WALLET_A, label="A")
        run_id = await enqueue_first_scan(session, wallet_id=wallet.id)
        await session.commit()

    async with db_session_factory() as session:
        await worker_main.handle_discovery(session, run_id)

    kinds = [(kind, params) for kind, _status, params in await _jobs(db_session_factory)]
    assert ("balance_scan", {"wallet_id": str(wallet.id), "chain": FIRST_SCAN_CHAIN}) in kinds


class _ZeroBalanceRpc:
    def __init__(self, **_kwargs: Any) -> None:
        pass

    async def __aenter__(self) -> _ZeroBalanceRpc:
        return self

    async def __aexit__(self, *_exc_info: object) -> bool:
        return False

    async def validate_chain(self) -> None:
        return None

    async def get_block_number(self) -> int:
        return 100

    async def get_block_time(self, _block_number: int) -> None:
        return None

    async def get_eth_balance(self, _address: str) -> int:
        return 0

    async def get_erc20_balance(self, **_kwargs: Any) -> int:
        return 0


@pytest.mark.integration
async def test_handle_balance_scan_continues_the_chain(
    db_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    test_secret_key: str,
) -> None:
    monkeypatch.setattr(worker_main, "RpcReader", _ZeroBalanceRpc)

    async with db_session_factory() as session:
        wallet = await add_wallet(session, address=_WALLET_A, label="A")
        run_id = await enqueue_job(
            session,
            kind=JobKind.BALANCE_SCAN,
            params={"wallet_id": str(wallet.id), "chain": FIRST_SCAN_CHAIN},
        )
        await session.commit()

    async with db_session_factory() as session:
        await worker_main.handle_balance_scan(session, run_id)

    kinds = [(kind, params) for kind, _status, params in await _jobs(db_session_factory)]
    assert ("quote_refresh", None) in kinds
