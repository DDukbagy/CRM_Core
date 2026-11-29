"""로컬 화면 점검용 가짜 Supabase (Auth + users 역할 조회만). 실제 Supabase 에는 접속하지 않는다"""
import os, time, uuid
import asyncpg
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from jose import jwt

SECRET = os.environ["SUPABASE_JWT_SECRET"]; AUD = os.environ.get("SUPABASE_JWT_AUDIENCE", "authenticated")
ISS = os.environ["SUPABASE_URL"].rstrip("/") + "/auth/v1"; DSN = os.environ["MOCK_DB_DSN"]; PASSWORD = "test1234"
OTP = "123456"  # 이메일 인증 코드 (메일은 보내지 않는다. 어떤 이메일이든 이 코드로 통과)
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"], expose_headers=["*"])
pool = None

@app.on_event("startup")
async def startup():
    global pool
    pool = await asyncpg.create_pool(DSN, min_size=1, max_size=4)

def _user(uid, email):
    return {"id": uid, "aud": AUD, "role": "authenticated", "email": email, "email_confirmed_at": "2026-01-01T00:00:00Z",
            "app_metadata": {"provider": "email", "providers": ["email"]}, "user_metadata": {}, "identities": [],
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"}

def _session(uid, email, method="password"):
    now = int(time.time())
    c = {"sub": uid, "email": email, "aud": AUD, "iss": ISS, "role": "authenticated", "iat": now, "exp": now + 3600, "session_id": str(uuid.uuid4()),
         "amr": [{"method": method, "timestamp": now}]}
    return {"access_token": jwt.encode(c, SECRET, algorithm="HS256"), "token_type": "bearer", "expires_in": 3600, "expires_at": now + 3600,
            "refresh_token": f"rt-{uid}", "user": _user(uid, email)}

def _err(st, code, msg): return JSONResponse({"code": st, "error_code": code, "msg": msg}, status_code=st)

async def _claims(req):
    a = req.headers.get("authorization", "")
    if not a.lower().startswith("bearer "): return None
    try: return jwt.decode(a[7:], SECRET, algorithms=["HS256"], audience=AUD)
    except Exception: return None

@app.post("/auth/v1/token")
async def token(req: Request):
    g = req.query_params.get("grant_type"); b = await req.json()
    if g == "password":
        r = await pool.fetchrow("select id::text, email from public.users where lower(email)=lower($1)", b.get("email") or "")
        if not r or b.get("password") != PASSWORD: return _err(400, "invalid_credentials", "Invalid login credentials")
        return _session(r["id"], r["email"])
    if g == "refresh_token":
        r = await pool.fetchrow("select id::text, email from public.users where id::text=$1", (b.get("refresh_token") or "").removeprefix("rt-"))
        return _session(r["id"], r["email"] or "") if r else _err(400, "refresh_token_not_found", "Invalid Refresh Token")
    return _err(400, "unsupported_grant_type", "unsupported")

@app.post("/auth/v1/otp")
async def otp(): return {}

@app.post("/auth/v1/verify")
async def verify(req: Request):
    """이메일 인증 코드 확인. 이미 회원이면 그 id, 처음이면 이메일에서 만든 고정 id (백엔드가 첫 로그인 때 회원을 만든다)"""
    b = await req.json(); email = (b.get("email") or "").strip().lower()
    if b.get("token") != OTP or not email: return _err(403, "otp_expired", "Token has expired or is invalid")
    r = await pool.fetchrow("select id::text from public.users where lower(email)=$1", email)
    return _session(r["id"] if r else str(uuid.uuid5(uuid.NAMESPACE_DNS, email)), email, method="otp")

@app.get("/auth/v1/user")
async def user(req: Request):
    c = await _claims(req)
    return _user(c["sub"], c.get("email") or "") if c else _err(401, "bad_jwt", "invalid JWT")

@app.post("/auth/v1/logout")
async def logout(): return Response(status_code=204)

@app.get("/rest/v1/users")
async def users_role(req: Request):
    c = await _claims(req); uid = req.query_params.get("id", "").removeprefix("eq."); rows = []
    if c and c["sub"] == uid:
        r = await pool.fetchrow("select role from public.users where id::text=$1", uid); rows = [{"role": r["role"]}] if r else []
    if "vnd.pgrst.object" in req.headers.get("accept", ""):
        return rows[0] if len(rows) == 1 else JSONResponse({"code": "PGRST116", "message": "no rows"}, status_code=406)
    return rows
