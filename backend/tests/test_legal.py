"""약관·개인정보처리방침 읽기 API (로그인 없이 읽는 공개 문서)"""
from __future__ import annotations

import re

import pytest
from httpx import ASGITransport, AsyncClient

from app.domains.legal import repository as legal
from app.domains.legal.operator import OPERATOR
from app.main import app

pytestmark = pytest.mark.asyncio


@pytest.fixture
async def anon():
    """로그인하지 않은 사용자 (인증 헤더 없음, DB 도 쓰지 않는다)"""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


def _all_text(doc: dict) -> str:
    parts = [doc["title"]]
    for section in doc["sections"]:
        parts.append(section["heading"] or "")
        for b in section["blocks"]:
            parts += [b.get("text") or "", *(b.get("items") or []), *(b.get("header") or [])]
            parts += [cell for row in (b.get("rows") or []) for cell in row]
    return "\n".join(parts)


async def test_목록은_로그인_없이_두_문서를_준다(anon):
    r = await anon.get("/legal")
    assert r.status_code == 200, r.text
    assert [(d["key"], d["title"]) for d in r.json()] == [("terms", "이용약관"), ("privacy", "개인정보처리방침")]


@pytest.mark.parametrize("key", ["terms", "privacy"])
async def test_문서는_로그인_없이_읽히고_빈_자리_표시가_남지_않는다(anon, key):
    r = await anon.get(f"/legal/{key}")
    assert r.status_code == 200, r.text
    doc = r.json()
    assert len(doc["sections"]) >= 5
    text = _all_text(doc)
    assert "{{" not in text and "}}" not in text       # 운영자 정보 자리가 모두 채워졌다
    assert not re.search(r"^\s*(##|\||- )", text, re.M)  # 글 파일의 기호가 본문에 새지 않았다


async def test_없는_문서는_404(anon):
    assert (await anon.get("/legal/unknown")).status_code == 404
    assert (await anon.get("/legal/..%2Foperator")).status_code == 404


async def test_운영자_정보가_비어_있으면_초안으로_표시된다(anon, monkeypatch):
    assert (await anon.get("/legal/privacy")).json()["is_draft"] is any(v.startswith("[") for v in OPERATOR.values())

    filled = {k: "값" for k in OPERATOR}
    monkeypatch.setattr(legal, "OPERATOR", filled)
    legal._load.cache_clear()
    try:
        doc = (await anon.get("/legal/privacy")).json()
        assert doc["is_draft"] is False and doc["effective_date"] == "값"
    finally:
        legal._load.cache_clear()


async def test_글_파일의_목록과_표가_블록으로_바뀐다():
    raw = "title: 시험\nversion: 1\n\n머리글\n\n## 첫 구역\n\n- 하나\n- 둘\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n\n문단\n\n- 따로 떨어진 목록\n"
    doc = legal.parse_document("terms", raw)
    assert [s.heading for s in doc.sections] == [None, "첫 구역"]
    blocks = doc.sections[1].blocks
    assert [b.type for b in blocks] == ["list", "table", "paragraph", "list"]
    assert blocks[0].items == ["하나", "둘"]
    assert (blocks[1].header, blocks[1].rows) == (["가", "나"], [["1", "2"]])


async def test_방침은_탈퇴_때_실제로_지우는_것과_보관_기간을_코드와_같게_말한다(anon):
    """방침의 숫자가 코드와 어긋나면 실패한다 (보관 기간을 바꾸면 문서도 함께 고쳐야 한다)"""
    from app.core.retention import RECORD_RETENTION_YEARS
    from app.domains.booking.repository import AUTO_COMPLETE_AFTER_DAYS

    privacy = _all_text((await anon.get("/legal/privacy")).json())
    terms = _all_text((await anon.get("/legal/terms")).json())
    assert f"{RECORD_RETENTION_YEARS}년" in privacy
    assert f"{AUTO_COMPLETE_AFTER_DAYS}일이 지나면 자동으로 완료" in terms
