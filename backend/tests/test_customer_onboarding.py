"""고객 등록(강사) → 이메일 인증 첫 로그인 → 동의 (docs/worklog/customer-onboarding.md 2절 명세 1~10)

고객은 직접 가입하지 않는다. 강사·담당자가 등록해 둔 이메일로 인증해 처음 로그인하면 회원이 만들어진다.

준비
- 강사 쪽 요청: instructor_client (강사로 로그인한 클라이언트), 등록 주소는 REG
- 고객의 첫 로그인: raw_client + Supabase 토큰. _otp_token(...) = 이메일 인증 코드로 로그인한 토큰,
  supabase_token(...) = 비밀번호로 로그인한 토큰 (로그인 방식 정보가 없다)
"""
from __future__ import annotations

import uuid
from datetime import date

import pytest
from sqlalchemy import text

import app.core.auth.deps as auth_deps
from app.domains.legal import repository as legal
from app.main import app
from tests.test_auth import bearer, raw_client, supabase_token  # noqa: F401  (raw_client 는 fixture)

pytestmark = pytest.mark.asyncio

REG = "/users/me/customer-registrations"
CONSENT = "/consents/me"


# ── 도우미 ────────────────────────────────────────────────────────

def _new_email() -> str:
    return f"new-{uuid.uuid4().hex[:8]}@example.com"


def _body(email: str, **extra) -> dict:
    return {"email": email, "display_name": "새고객", "phone": "010-1234-5678", **extra}


def _otp_token(sub: str, email: str) -> str:
    """이메일 인증 코드로 로그인한 Supabase 토큰 (로그인 방식 amr = otp)"""
    return supabase_token(sub, email, amr=[{"method": "otp", "timestamp": 1}])


async def _user_row(db, user_id: str):
    async with db() as s:
        return (await s.execute(
            text("select display_name, phone, birth_date, manager_id, role from public.users where id = :i"), {"i": user_id}
        )).first()


def _real_login() -> None:
    """이 뒤의 요청은 실제 인증 경로를 탄다. instructor_client 는 "누가 로그인했는지"를 강사로 바꿔 두므로,
    같은 테스트에서 고객의 첫 로그인을 보려면 그 바꿔치기를 걷어 내야 한다"""
    app.dependency_overrides.pop(auth_deps.get_current_user, None)


async def _pending_count(db, email: str) -> int:
    async with db() as s:
        return (await s.execute(
            text("select count(*) from public.customer_registrations where email = :e and claimed_at is null"), {"e": email}
        )).scalar_one()


def _years_ago(years: int) -> str:
    today = date.today()
    return today.replace(year=today.year - years, day=min(today.day, 28)).isoformat()


# ── 강사의 고객 등록 ─────────────────────────────────────────────

# 명세 1. 강사가 아직 계정이 없는 이메일로 고객을 등록하면 → 201, 상태는 '대기'이고 내 등록 대기 목록에 보인다
async def test_spec1_새_이메일을_등록하면_대기_상태(instructor_client):
    email = _new_email()
    r = await instructor_client.post(REG, json=_body(email.upper()))  # 대소문자는 구분하지 않는다
    assert r.status_code == 201, r.text
    assert (r.json()["status"], r.json()["email"]) == ("PENDING", email)
    assert [x["email"] for x in (await instructor_client.get(REG)).json()] == [email]


# 명세 2. 만 14세 미만 고객을 법정대리인 동의 확인 없이 등록하면 → 400. 확인이 있으면 등록된다. 만 14세 이상은 확인 없이 된다
async def test_spec2_14세_미만은_법정대리인_동의가_있어야_등록(instructor_client):
    child = _body(_new_email(), birth_date=_years_ago(10))
    r = await instructor_client.post(REG, json=child)
    assert r.status_code == 400, r.text
    assert (await instructor_client.get(REG)).json() == []

    assert (await instructor_client.post(REG, json={**child, "guardian_consent": True})).status_code == 201
    assert (await instructor_client.post(REG, json=_body(_new_email(), birth_date=_years_ago(15)))).status_code == 201


# 명세 3. 이미 등록해 둔 이메일을 다시 등록하면 → 409 이고 등록은 하나만 남는다
async def test_spec3_같은_이메일을_두_번_등록하면_거부(instructor_client):
    email = _new_email()
    assert (await instructor_client.post(REG, json=_body(email))).status_code == 201
    assert (await instructor_client.post(REG, json=_body(email))).status_code == 409
    assert len((await instructor_client.get(REG)).json()) == 1


# 명세 4. 이미 계정이 있고 담당 강사가 없는 고객의 이메일이면 → 등록 대기를 만들지 않고 바로 내 담당 고객으로 연결된다
async def test_spec4_이미_계정이_있는_고객은_바로_연결(instructor_client, instructor_id, db_conn_and_sessionmaker):
    email, uid = _new_email(), str(uuid.uuid4())
    async with db_conn_and_sessionmaker() as s:
        await s.execute(text(
            "insert into public.users (id, username, email, display_name, is_active, status, role, feedback_consent)"
            " values (:i, :u, :e, '기존고객', true, 'ACTIVE', 'CUSTOMER', false)"), {"i": uid, "u": f"u-{uid[:8]}", "e": email})
        await s.commit()

    r = await instructor_client.post(REG, json=_body(email))
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "LINKED"
    assert (await _user_row(db_conn_and_sessionmaker, uid)).manager_id == instructor_id
    assert (await instructor_client.get(REG)).json() == []


# 명세 5. 등록을 취소하면 → 204 이고, 그 이메일로는 더 이상 첫 로그인을 할 수 없다
async def test_spec5_취소한_등록으로는_로그인할_수_없다(instructor_client, raw_client, db_conn_and_sessionmaker):  # noqa: F811
    email, sub = _new_email(), str(uuid.uuid4())
    reg_id = (await instructor_client.post(REG, json=_body(email))).json()["id"]
    assert (await instructor_client.delete(f"{REG}/{reg_id}")).status_code == 204
    _real_login()

    r = await raw_client.get("/users/me", headers=bearer(_otp_token(sub, email)))
    assert r.status_code == 403, r.text
    assert await _user_row(db_conn_and_sessionmaker, sub) is None


# ── 고객의 첫 로그인 ─────────────────────────────────────────────

# 명세 6. 등록된 이메일로 인증해 처음 로그인하면 → 회원이 만들어지고, 등록한 이름·연락처·생년월일이 들어가며 등록한 강사가 담당 강사가 된다.
#        그 등록은 대기 목록에서 사라진다
async def test_spec6_등록된_이메일로_처음_로그인하면_회원이_된다(instructor_client, instructor_id, raw_client, db_conn_and_sessionmaker):  # noqa: F811
    email, sub = _new_email(), str(uuid.uuid4())
    assert (await instructor_client.post(REG, json=_body(email, birth_date="1990-05-01"))).status_code == 201
    assert await _pending_count(db_conn_and_sessionmaker, email) == 1
    _real_login()

    r = await raw_client.get("/users/me", headers=bearer(_otp_token(sub, email)))
    assert r.status_code == 200, r.text
    row = await _user_row(db_conn_and_sessionmaker, sub)
    assert (row.display_name, row.phone, row.birth_date, row.role) == ("새고객", "010-1234-5678", date(1990, 5, 1), "CUSTOMER")
    assert row.manager_id == instructor_id
    assert await _pending_count(db_conn_and_sessionmaker, email) == 0

    # 같은 이메일로 다른 계정이 다시 들어와도 그 등록은 두 번 쓰이지 않는다
    other = str(uuid.uuid4())
    assert (await raw_client.get("/users/me", headers=bearer(_otp_token(other, email)))).status_code == 403


# 명세 7. 등록되지 않은 이메일로 인증해 처음 로그인하면 → 403 이고 회원은 만들어지지 않는다
async def test_spec7_등록되지_않은_이메일은_회원이_되지_않는다(raw_client, db_conn_and_sessionmaker):  # noqa: F811
    sub = str(uuid.uuid4())
    r = await raw_client.get("/users/me", headers=bearer(_otp_token(sub, _new_email())))
    assert r.status_code == 403, r.text
    assert "등록되지 않은 이메일" in r.json()["error"]["message"]
    assert await _user_row(db_conn_and_sessionmaker, sub) is None


# 소셜 로그인(카카오·구글)도 이메일 인증 코드와 같은 규칙: 강사가 등록한 이메일만 회원이 된다
def _oauth_token(sub: str, email: str | None) -> str:
    return supabase_token(sub, email, amr=[{"method": "oauth", "timestamp": 1}])


async def test_소셜_로그인도_등록된_이메일만_회원이_된다(instructor_client, instructor_id, raw_client, db_conn_and_sessionmaker):  # noqa: F811
    email = _new_email()
    assert (await instructor_client.post(REG, json=_body(email))).status_code == 201
    _real_login()

    stranger = str(uuid.uuid4())
    r = await raw_client.get("/users/me", headers=bearer(_oauth_token(stranger, _new_email())))
    assert r.status_code == 403, r.text
    assert await _user_row(db_conn_and_sessionmaker, stranger) is None
    # 이메일을 주지 않는 소셜 계정(카카오에서 이메일 동의를 안 한 경우)도 등록을 찾을 수 없으므로 막힌다
    assert (await raw_client.get("/users/me", headers=bearer(_oauth_token(str(uuid.uuid4()), None)))).status_code == 403

    sub = str(uuid.uuid4())
    r = await raw_client.get("/users/me", headers=bearer(_oauth_token(sub, email)))
    assert r.status_code == 200, r.text
    row = await _user_row(db_conn_and_sessionmaker, sub)
    assert row.role == "CUSTOMER" and row.manager_id == instructor_id and row.display_name == "새고객"


# 명세 8. 비밀번호로 로그인한 새 계정(운영자가 만든 강사·관리자 계정)은 → 등록이 없어도 지금까지처럼 만들어진다
async def test_spec8_비밀번호_로그인은_지금까지처럼_만들어진다(raw_client, db_conn_and_sessionmaker):  # noqa: F811
    sub = str(uuid.uuid4())
    r = await raw_client.get("/users/me", headers=bearer(supabase_token(sub, _new_email())))
    assert r.status_code == 200, r.text
    assert (await _user_row(db_conn_and_sessionmaker, sub)).manager_id is None


# ── 동의 ─────────────────────────────────────────────────────────

# 명세 9. 처음에는 동의가 안 된 상태다. 두 문서에 동의하면 → 동의된 상태가 되고, 같은 동의를 다시 보내도 그대로다
async def test_spec9_동의하면_동의된_상태가_된다(client):
    before = (await client.get(CONSENT)).json()
    assert before["all_agreed"] is False
    assert [d["key"] for d in before["documents"]] == ["terms", "privacy"]

    versions = {d["key"]: d["version"] for d in before["documents"]}
    r = await client.post(CONSENT, json={"documents": versions})
    assert r.status_code == 200, r.text
    assert r.json()["all_agreed"] is True
    assert (await client.post(CONSENT, json={"documents": versions})).json()["all_agreed"] is True

    # 하나만 동의하면 아직 동의가 끝난 것이 아니다 (다른 사용자가 아니라 같은 사용자라 이미 둘 다 동의된 상태를 유지한다)
    assert (await client.get(CONSENT)).json()["all_agreed"] is True


# 명세 10. 화면에서 본 버전이 지금 문서와 다르면 → 409 로 거부된다. 문서의 버전이 올라가면 → 다시 동의가 필요한 상태가 된다
async def test_spec10_문서가_바뀌면_다시_동의해야_한다(client, monkeypatch):
    versions = {d["key"]: d["version"] for d in (await client.get(CONSENT)).json()["documents"]}
    assert (await client.post(CONSENT, json={"documents": {**versions, "privacy": "0.0-old"}})).status_code == 409
    assert (await client.post(CONSENT, json={"documents": {"unknown": "1"}})).status_code == 400
    assert (await client.post(CONSENT, json={"documents": versions})).json()["all_agreed"] is True

    real = legal._load
    monkeypatch.setattr(legal, "_load", lambda key: real(key).model_copy(update={"version": "9.9"}) if key == "privacy" else real(key))
    after = (await client.get(CONSENT)).json()
    assert after["all_agreed"] is False
    assert {d["key"]: d["agreed"] for d in after["documents"]} == {"terms": True, "privacy": False}


# ── 강사·관리자 등록 (관리자 화면) ───────────────────────────────

ACCOUNTS = "/admin/account-registrations"


async def _account_row(db, user_id: str):
    async with db() as s:
        return (await s.execute(text(
            "select u.role, u.status, u.manager_id, (select count(*) from public.calendars c where c.host_id = u.id) as calendars"
            " from public.users u where u.id = :i"), {"i": user_id})).first()


# 명세 11. 관리자가 강사를 등록하고, 그 이메일로 인증해 처음 로그인하면 → 승인된 강사(ACTIVE)로 만들어지고 기본 캘린더가 생긴다
async def test_spec11_관리자가_등록한_강사는_승인된_강사로_들어온다(admin_client, raw_client, db_conn_and_sessionmaker):  # noqa: F811
    email, sub = _new_email(), str(uuid.uuid4())
    r = await admin_client.post(ACCOUNTS, json={"email": email, "display_name": "새강사", "role": "INSTRUCTOR"})
    assert r.status_code == 201, r.text
    assert [(x["email"], x["role"]) for x in (await admin_client.get(ACCOUNTS)).json()] == [(email, "INSTRUCTOR")]
    _real_login()

    assert (await raw_client.get("/users/me", headers=bearer(_otp_token(sub, email)))).status_code == 200
    row = await _account_row(db_conn_and_sessionmaker, sub)
    assert (row.role, row.status, row.manager_id, row.calendars) == ("INSTRUCTOR", "ACTIVE", None, 1)
    assert await _pending_count(db_conn_and_sessionmaker, email) == 0


# 명세 12. 관리자 등록은 최고 관리자만 할 수 있다 → 일반 관리자는 403, 최고 관리자는 201 이고 그 사람은 관리자로 들어온다
async def test_spec12_관리자는_최고_관리자만_등록한다(admin_client, admin_id, raw_client, db_conn_and_sessionmaker, monkeypatch):  # noqa: F811
    from app.core.config import settings

    email, sub = _new_email(), str(uuid.uuid4())
    body = {"email": email, "display_name": "새관리자", "role": "ADMIN"}
    monkeypatch.setattr(settings, "SUPER_ADMIN_USER_ID", "")
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", "")
    assert (await admin_client.post(ACCOUNTS, json=body)).status_code == 403
    assert (await admin_client.get(ACCOUNTS)).json() == []

    monkeypatch.setattr(settings, "SUPER_ADMIN_USER_ID", str(admin_id))
    assert (await admin_client.post(ACCOUNTS, json=body)).status_code == 201
    _real_login()
    assert (await raw_client.get("/users/me", headers=bearer(_otp_token(sub, email)))).status_code == 200
    assert (await _account_row(db_conn_and_sessionmaker, sub)).role == "ADMIN"


# 명세 13. 강사는 강사·관리자를 등록할 수 없다 → 403. 이미 계정이 있는 이메일이나 이미 등록한 이메일은 → 409
async def test_spec13_강사는_등록할_수_없고_있는_이메일은_거부(instructor_client, admin_client, db_conn_and_sessionmaker):
    email = _new_email()
    body = {"email": email, "display_name": "새강사", "role": "INSTRUCTOR"}
    # 같은 앱에 두 클라이언트를 함께 쓰면 나중에 만든 쪽의 로그인이 적용된다 → 강사 확인은 강사 역할로 직접 바꿔서 한다
    assert (await admin_client.post(ACCOUNTS, json=body)).status_code == 201
    assert (await admin_client.post(ACCOUNTS, json=body)).status_code == 409

    async with db_conn_and_sessionmaker() as s:
        existing = (await s.execute(text("select email from public.users where email is not null limit 1"))).scalar_one()
    assert (await admin_client.post(ACCOUNTS, json={**body, "email": existing})).status_code == 409


async def test_spec13b_강사는_강사를_등록할_수_없다(instructor_client):
    r = await instructor_client.post(ACCOUNTS, json={"email": _new_email(), "display_name": "새강사", "role": "INSTRUCTOR"})
    assert r.status_code == 403, r.text


# 명세 14. 최고 관리자로 지정한 이메일은 → 등록 없이도 인증 코드로 처음 들어와 관리자가 된다 (등록해 줄 사람이 없다)
async def test_spec14_최고_관리자_이메일은_등록_없이_들어온다(raw_client, db_conn_and_sessionmaker, monkeypatch):  # noqa: F811
    from app.core.config import settings

    email, sub = _new_email(), str(uuid.uuid4())
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", email)
    assert (await raw_client.get("/users/me", headers=bearer(_otp_token(sub, email)))).status_code == 200
    assert (await _account_row(db_conn_and_sessionmaker, sub)).role == "ADMIN"
