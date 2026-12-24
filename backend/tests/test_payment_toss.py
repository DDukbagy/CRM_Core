# 앱 결제(토스페이먼츠): 주문 만들기 → 승인 → 수강권 발급
# 토스 서버는 부르지 않는다. app.core.toss.confirm_payment 를 가짜로 바꿔 승인·거절·연결 실패를 만든다.
from __future__ import annotations

import asyncio
import uuid
from datetime import timedelta

import pytest
import pytest_asyncio
from fastapi import Request
from pydantic import SecretStr
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.domains.payment.router as payment_router
from app.core import toss
from app.core.auth import deps as auth_deps
from app.core.auth.deps import CurrentUser
from app.core.clock import today_kst
from app.core.config import settings
from app.db.session import get_session
from app.main import app
from tests.conftest import insert_user

pytestmark = pytest.mark.asyncio

PRICE = 500000


class FakeToss:
    """토스 승인 API 대역: 부른 횟수를 세고, 정해 둔 결과를 돌려준다"""

    def __init__(self):
        self.calls: list[tuple[str, str, int]] = []
        self.error: toss.TossError | None = None
        self.result: dict | None = None
        self.delay = 0.0

    async def confirm(self, payment_key: str, order_id: str, amount: int) -> dict:
        self.calls.append((payment_key, order_id, amount))
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error:
            raise self.error
        return self.result or {"status": "DONE", "totalAmount": amount, "orderId": order_id, "paymentKey": payment_key}


@pytest_asyncio.fixture
async def fake_toss(monkeypatch):
    payment_router.limiter.reset()
    monkeypatch.setattr(settings, "TOSS_SECRET_KEY", SecretStr("test_sk_dummy"))
    fake = FakeToss()
    monkeypatch.setattr(toss, "confirm_payment", fake.confirm)
    yield fake
    payment_router.limiter.reset()


@pytest_asyncio.fixture
async def shop(actor, db_conn_and_sessionmaker):
    """강사 1명과 그 담당 고객, 판매 중인 10회권(50만원). 다른 강사와 그 상품도 하나"""
    act, people = actor
    async with db_conn_and_sessionmaker() as session:
        inst = await insert_user(session, "INSTRUCTOR")
        rival = await insert_user(session, "INSTRUCTOR")
        cust = await insert_user(session, "CUSTOMER", manager_id=inst)
        other = await insert_user(session, "CUSTOMER", manager_id=inst)

        async def add_type(owner, price=PRICE, active=True) -> int:
            return (await session.execute(
                text("insert into public.lesson_pass_types (instructor_id, name, duration_hours, session_count, price, is_active)"
                     " values (:i, '10회권', 1, 10, :p, :a) returning id"),
                {"i": str(owner), "p": price, "a": active},
            )).scalar_one()

        ids = {
            "inst": inst, "cust": cust,
            "type": await add_type(inst), "inactive": await add_type(inst, active=False),
            "no_price": await add_type(inst, price=None), "rival_type": await add_type(rival),
        }
        await session.commit()
    people.update(inst=(inst, "INSTRUCTOR"), cust=(cust, "CUSTOMER"), other=(other, "CUSTOMER"))
    return act, ids


async def _order(act, pass_type_id: int) -> dict:
    r = await act("cust").post("/payments/toss/orders", json={"pass_type_id": pass_type_id})
    assert r.status_code == 201, r.text
    return r.json()


def _confirm_body(order: dict, **over) -> dict:
    return {"payment_key": "pay_test_1", "order_id": order["order_id"], "amount": order["amount"], **over}


async def _rows(sessionmaker, sql: str, **params):
    async with sessionmaker() as session:
        return (await session.execute(text(sql), params)).all()


async def test_order_then_confirm_issues_a_pass(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    order = await _order(act, ids["type"])
    assert order["amount"] == PRICE and order["order_name"] == "10회권" and order["customer_key"] == str(ids["cust"])
    assert 10 <= len(order["order_id"]) <= 64

    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "COMPLETED" and body["method"] == "TOSS" and body["pg_payment_id"] == "pay_test_1"
    assert fake_toss.calls == [("pay_test_1", order["order_id"], PRICE)]

    passes = await _rows(
        db_conn_and_sessionmaker,
        "select id, sessions_total, sessions_used, price_paid, status, instructor_id from public.customer_passes where customer_id = :c",
        c=str(ids["cust"]),
    )
    assert [(p.id, p.sessions_total, p.sessions_used, p.price_paid, p.status) for p in passes] == [
        (body["customer_pass_id"], 10, 0, PRICE, "ACTIVE")
    ]
    assert passes[0].instructor_id == ids["inst"]
    # 강사 매출 목록에도 보인다
    listed = (await act("inst").get("/payments")).json()
    assert [p["id"] for p in listed] == [body["id"]]


async def test_confirming_twice_issues_only_one_pass(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    order = await _order(act, ids["type"])
    first = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    again = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert first.status_code == 200 and again.status_code == 200
    assert again.json()["customer_pass_id"] == first.json()["customer_pass_id"]
    assert len(fake_toss.calls) == 1
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.customer_passes where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 1


async def test_concurrent_confirms_issue_only_one_pass(fake_toss):
    """같은 주문의 승인 요청 2개가 겹쳐도 토스 승인과 수강권 발급은 한 번.

    다른 테스트의 DB 연결 1개로는 요청이 줄을 서서 겹치지 않는다. 요청마다 별도 연결을 쓰고 실제로 commit 하며,
    끝나면 만든 데이터를 직접 지운다 (test_concurrency.py 와 같은 방식).
    """
    engine = create_async_engine(settings.ASYNC_DATABASE_URL, pool_size=5, max_overflow=0)
    real_db = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    async with real_db() as session:
        inst = await insert_user(session, "INSTRUCTOR")
        cust = await insert_user(session, "CUSTOMER", manager_id=inst)
        type_id = (await session.execute(
            text("insert into public.lesson_pass_types (instructor_id, name, duration_hours, session_count, price, is_active)"
                 " values (:i, '10회권', 1, 10, :p, true) returning id"), {"i": str(inst), "p": PRICE},
        )).scalar_one()
        await session.commit()

    async def override_session():
        async with real_db() as session:
            yield session

    async def override_user():
        return CurrentUser(id=str(cust), email=None, phone=None, username="cust", display_name="cust",
                           role="CUSTOMER", status="ACTIVE", is_active=True)

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[auth_deps.get_current_user] = override_user
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r = await client.post("/payments/toss/orders", json={"pass_type_id": type_id})
            assert r.status_code == 201, r.text
            order = r.json()
            fake_toss.delay = 0.3  # 첫 요청이 토스 응답을 기다리는 동안 둘째 요청이 주문 행의 잠금에서 기다린다
            results = await asyncio.gather(*(client.post("/payments/toss/confirm", json=_confirm_body(order)) for _ in range(2)))
        assert [x.status_code for x in results] == [200, 200]
        assert results[0].json()["customer_pass_id"] == results[1].json()["customer_pass_id"]
        assert len(fake_toss.calls) == 1
        count = await _rows(real_db, "select count(*) from public.customer_passes where customer_id = :c", c=str(cust))
        assert count[0][0] == 1
    finally:
        app.dependency_overrides.clear()
        async with real_db() as session:
            await session.execute(text("delete from public.payments where customer_id = :c"), {"c": str(cust)})
            await session.execute(text("delete from public.customer_passes where customer_id = :c"), {"c": str(cust)})
            await session.execute(text("delete from public.lesson_pass_types where instructor_id = :i"), {"i": str(inst)})
            await session.execute(text("delete from public.users where id in (:c, :i)"), {"c": str(cust), "i": str(inst)})
            await session.commit()
        await engine.dispose()


async def test_amount_is_decided_by_the_server(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    order = await _order(act, ids["type"])
    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order, amount=1000))
    assert r.status_code == 400, r.text
    assert fake_toss.calls == []
    # 금액이 맞으면 같은 주문으로 다시 승인할 수 있다
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 200


async def test_ongoing_promotion_price_is_charged(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    today = today_kst()
    async with db_conn_and_sessionmaker() as session:
        await session.execute(
            text("insert into public.promotions (instructor_id, pass_type_id, title, discount_type, discount_value, start_date, end_date, is_active)"
                 " values (:i, :t, '연말 할인', 'PERCENT', 10, :s, :e, true), (:i, :t, '끝난 할인', 'PERCENT', 50, :s2, :e2, true)"),
            {"i": str(ids["inst"]), "t": ids["type"], "s": today, "e": today + timedelta(days=7),
             "s2": today - timedelta(days=30), "e2": today - timedelta(days=1)},
        )
        await session.commit()
    order = await _order(act, ids["type"])
    assert order["amount"] == 450000
    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 200 and r.json()["amount"] == 450000


async def test_rejected_by_toss_marks_failed_and_issues_nothing(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    order = await _order(act, ids["type"])
    fake_toss.error = toss.TossError("REJECT_CARD_COMPANY", "결제 승인이 거절되었습니다")
    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 400, r.text
    assert r.json()["error"]["code"] == "REJECT_CARD_COMPANY" and r.json()["error"]["message"] == "결제 승인이 거절되었습니다"
    rows = await _rows(db_conn_and_sessionmaker, "select status, customer_pass_id from public.payments where order_id = :o", o=order["order_id"])
    assert [(x.status, x.customer_pass_id) for x in rows] == [("FAILED", None)]
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.customer_passes where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 0
    # 실패한 주문은 다시 승인할 수 없다 (새 주문으로 다시 결제)
    fake_toss.error = None
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 409


async def test_network_failure_keeps_the_order_pending(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    order = await _order(act, ids["type"])
    fake_toss.error = toss.TossError("NETWORK_ERROR", "결제 서버에 연결하지 못했습니다.", retryable=True)
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 502
    rows = await _rows(db_conn_and_sessionmaker, "select status from public.payments where order_id = :o", o=order["order_id"])
    assert rows[0].status == "PENDING"
    # 결제가 됐는지 모르는 상태이므로 다시 승인을 시도할 수 있다
    fake_toss.error = None
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 200


async def test_unexpected_toss_result_issues_nothing(shop, fake_toss, db_conn_and_sessionmaker):
    act, ids = shop
    order = await _order(act, ids["type"])
    fake_toss.result = {"status": "DONE", "totalAmount": 1000}
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 502
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.customer_passes where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 0


async def test_who_can_order_what(shop, fake_toss):
    act, ids = shop
    post = lambda who, type_id: act(who).post("/payments/toss/orders", json={"pass_type_id": type_id})  # noqa: E731
    assert (await post("cust", ids["rival_type"])).status_code == 404   # 담당 강사가 아닌 강사의 상품
    assert (await post("cust", 99999999)).status_code == 404
    assert (await post("cust", ids["inactive"])).status_code == 400     # 판매 중지
    assert (await post("cust", ids["no_price"])).status_code == 400     # 가격 없음
    assert (await post("inst", ids["type"])).status_code == 403         # 고객만


async def test_order_of_another_customer_cannot_be_confirmed(shop, fake_toss):
    act, ids = shop
    order = await _order(act, ids["type"])
    r = await act("other").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 404, r.text
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order, order_id=f"crm-{uuid.uuid4().hex}"))).status_code == 404
    assert fake_toss.calls == []


async def test_without_secret_key_payment_api_is_unavailable(shop, monkeypatch):
    act, ids = shop
    payment_router.limiter.reset()
    monkeypatch.setattr(settings, "TOSS_SECRET_KEY", None)
    assert (await act("cust").post("/payments/toss/orders", json={"pass_type_id": ids["type"]})).status_code == 503


# 결제창이 열려 있는 동안 상품이 지워지는 경우 · 결제하지 않은 주문

async def test_product_deleted_during_checkout_is_not_charged(shop, fake_toss, db_conn_and_sessionmaker):
    """결제창을 연 사이 강사가 상품을 지우면, 토스를 부르지 않고 끝낸다 (돈이 나가지 않는다)"""
    act, ids = shop
    order = await _order(act, ids["type"])
    assert (await act("inst").delete(f"/passes/types/{ids['type']}")).status_code == 204

    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 409, r.text
    assert fake_toss.calls == []
    rows = await _rows(db_conn_and_sessionmaker, "select status, pg_payment_id from public.payments where order_id = :o", o=order["order_id"])
    assert (rows[0].status, rows[0].pg_payment_id) == ("FAILED", None)
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.customer_passes where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 0


async def test_product_cannot_be_deleted_while_a_payment_is_being_confirmed(shop, fake_toss, db_conn_and_sessionmaker):
    """승인을 요청했는데 결과를 못 받은 주문(결제됐을 수 있다)이 있으면 상품을 지울 수 없다. 다시 승인하면 수강권이 나온다"""
    act, ids = shop
    order = await _order(act, ids["type"])
    fake_toss.error = toss.TossError("NETWORK_ERROR", "결제 서버에 연결하지 못했습니다.", retryable=True)
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 502
    rows = await _rows(db_conn_and_sessionmaker, "select status, pg_payment_id from public.payments where order_id = :o", o=order["order_id"])
    assert (rows[0].status, rows[0].pg_payment_id) == ("PENDING", "pay_test_1")

    assert (await act("inst").delete(f"/passes/types/{ids['type']}")).status_code == 409

    fake_toss.error = None
    done = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert done.status_code == 200, done.text
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.customer_passes where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 1


async def test_order_in_approval_refuses_another_payment_key(shop, fake_toss):
    act, ids = shop
    order = await _order(act, ids["type"])
    fake_toss.error = toss.TossError("NETWORK_ERROR", "결제 서버에 연결하지 못했습니다.", retryable=True)
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 502
    fake_toss.error = None
    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order, payment_key="pay_other"))
    assert r.status_code == 409, r.text
    assert len(fake_toss.calls) == 1


async def test_unpaid_order_does_not_block_account_deletion(shop, fake_toss, db_conn_and_sessionmaker):
    """결제창만 열고 닫은 주문은 거래 기록이 아니다: 회원 삭제를 막지 않고 함께 지워진다"""
    act, ids = shop
    await _order(act, ids["type"])
    assert (await act("inst").delete(f"/users/{ids['cust']}")).status_code == 204
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.payments where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 0


async def test_order_in_approval_still_blocks_account_deletion(shop, fake_toss, db_conn_and_sessionmaker):
    """승인을 요청한 주문은 결제됐을 수 있으므로 거래 기록으로 남는다"""
    act, ids = shop
    order = await _order(act, ids["type"])
    fake_toss.error = toss.TossError("NETWORK_ERROR", "결제 서버에 연결하지 못했습니다.", retryable=True)
    assert (await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))).status_code == 502
    assert (await act("inst").delete(f"/users/{ids['cust']}")).status_code == 409
    count = await _rows(db_conn_and_sessionmaker, "select count(*) from public.payments where customer_id = :c", c=str(ids["cust"]))
    assert count[0][0] == 1


async def test_product_deletion_during_a_confirm_in_flight_is_refused(fake_toss):
    """토스 응답을 기다리는 동안 들어온 상품 삭제는 거절된다 (승인을 요청한 주문이 걸려 있다).

    삭제가 되면 결제는 승인됐는데 상품이 없어 수강권을 못 내준다.
    요청마다 별도 연결을 쓰고 실제로 commit 한다 (test_concurrent_confirms_issue_only_one_pass 와 같은 방식).
    """
    engine = create_async_engine(settings.ASYNC_DATABASE_URL, pool_size=5, max_overflow=0)
    real_db = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    async with real_db() as session:
        inst = await insert_user(session, "INSTRUCTOR")
        cust = await insert_user(session, "CUSTOMER", manager_id=inst)
        type_id = (await session.execute(
            text("insert into public.lesson_pass_types (instructor_id, name, duration_hours, session_count, price, is_active)"
                 " values (:i, '10회권', 1, 10, :p, true) returning id"), {"i": str(inst), "p": PRICE},
        )).scalar_one()
        await session.commit()

    async def override_session():
        async with real_db() as session:
            yield session

    async def override_user(request: Request):
        who, role = (inst, "INSTRUCTOR") if request.headers.get("x-test-as") == "inst" else (cust, "CUSTOMER")
        return CurrentUser(id=str(who), email=None, phone=None, username=role, display_name=role,
                           role=role, status="ACTIVE", is_active=True)

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[auth_deps.get_current_user] = override_user
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r = await client.post("/payments/toss/orders", json={"pass_type_id": type_id})
            assert r.status_code == 201, r.text
            order = r.json()
            fake_toss.delay = 0.5

            async def delete_soon():
                await asyncio.sleep(0.2)  # 승인 요청이 토스 응답을 기다리는 중
                return await client.delete(f"/passes/types/{type_id}", headers={"x-test-as": "inst"})

            confirmed, deleted = await asyncio.gather(
                client.post("/payments/toss/confirm", json=_confirm_body(order)), delete_soon()
            )
        assert confirmed.status_code == 200, confirmed.text
        assert deleted.status_code == 409, deleted.text
        count = await _rows(real_db, "select count(*) from public.customer_passes where customer_id = :c", c=str(cust))
        assert count[0][0] == 1
    finally:
        app.dependency_overrides.clear()
        async with real_db() as session:
            await session.execute(text("delete from public.payments where customer_id = :c"), {"c": str(cust)})
            await session.execute(text("delete from public.customer_passes where customer_id = :c"), {"c": str(cust)})
            await session.execute(text("delete from public.lesson_pass_types where instructor_id = :i"), {"i": str(inst)})
            await session.execute(text("delete from public.users where id in (:c, :i)"), {"c": str(cust), "i": str(inst)})
            await session.commit()
        await engine.dispose()


# 결제창이 열려 있는 동안 상품 내용이 바뀌는 경우

async def test_product_edited_during_checkout_issues_what_was_ordered(shop, fake_toss, db_conn_and_sessionmaker):
    """결제창을 연 사이 강사가 횟수·시간·가격을 고쳐도, 고객은 주문할 때의 내용과 가격으로 받는다"""
    act, ids = shop
    order = await _order(act, ids["type"])
    edited = await act("inst").patch(f"/passes/types/{ids['type']}", json={"session_count": 5, "duration_hours": 2, "price": 900000})
    assert edited.status_code == 200, edited.text

    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 200, r.text
    assert fake_toss.calls == [("pay_test_1", order["order_id"], PRICE)]
    passes = await _rows(
        db_conn_and_sessionmaker,
        "select sessions_total, duration_hours, price_paid from public.customer_passes where customer_id = :c", c=str(ids["cust"]),
    )
    assert [(p.sessions_total, p.duration_hours, p.price_paid) for p in passes] == [(10, 1, PRICE)]

    # 고친 뒤에 새로 만든 주문은 고친 내용으로 발급된다
    later = await _order(act, ids["type"])
    assert later["amount"] == 900000
    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(later, payment_key="pay_test_2"))
    assert r.status_code == 200, r.text
    passes = await _rows(
        db_conn_and_sessionmaker,
        "select sessions_total, duration_hours, price_paid from public.customer_passes where customer_id = :c order by id", c=str(ids["cust"]),
    )
    assert [(p.sessions_total, p.duration_hours, p.price_paid) for p in passes] == [(10, 1, PRICE), (5, 2, 900000)]


async def test_order_without_recorded_terms_uses_the_product(shop, fake_toss, db_conn_and_sessionmaker):
    """주문 내용을 적어 두기 전에 만든 주문(칸이 비어 있다)은 지금 상품 값으로 발급한다"""
    act, ids = shop
    order = await _order(act, ids["type"])
    async with db_conn_and_sessionmaker() as session:
        await session.execute(
            text("update public.payments set order_session_count = null, order_duration_hours = null where order_id = :o"),
            {"o": order["order_id"]},
        )
        await session.commit()
    r = await act("cust").post("/payments/toss/confirm", json=_confirm_body(order))
    assert r.status_code == 200, r.text
    passes = await _rows(
        db_conn_and_sessionmaker,
        "select sessions_total, duration_hours from public.customer_passes where customer_id = :c", c=str(ids["cust"]),
    )
    assert [(p.sessions_total, p.duration_hours) for p in passes] == [(10, 1)]
