"""AUD-991: security headers + scheme-aware session cookie."""

from __future__ import annotations

import uuid

import httpx
import pytest
from fastapi import Response
from starlette.requests import Request

from audr.api.app import app
from audr.api.auth import _set_session_cookie

pytestmark = pytest.mark.unit


def _req(scheme: str) -> Request:
    return Request(
        {
            "type": "http",
            "scheme": scheme,
            "method": "GET",
            "path": "/",
            "headers": [],
            "query_string": b"",
            "server": ("t", 80),
        }
    )


@pytest.mark.parametrize(("scheme", "secure"), [("http", False), ("https", True)])
def test_cookie_secure_flag_follows_scheme(scheme: str, secure: bool) -> None:
    resp = Response()
    _set_session_cookie(_req(scheme), resp, uuid.uuid4())
    cookie = resp.headers["set-cookie"].lower()
    assert ("; secure" in cookie) is secure
    assert "httponly" in cookie


@pytest.mark.parametrize(("base", "hsts"), [("http://test", False), ("https://test", True)])
async def test_security_headers(base: str, hsts: bool) -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=base) as c:
        r = await c.get("/api/v1/health/live")
    h = r.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "same-origin"
    assert "frame-ancestors 'none'" in h["content-security-policy"]
    assert ("strict-transport-security" in h) is hsts
