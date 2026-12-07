# Dev Runbook (개발 명령어 모음)

이 문서는 **개발/운영 중 자주 쓰는 명령어를 정리한 실행 가이드**입니다. 모든 명령은 저장소 루트에서 실행합니다.
전체 목록은 `make help` 로 볼 수 있습니다.

## 타깃 이름 규칙

`<대상><동작>`, 소문자 붙여쓰기. 예) `iweb` = 강사 앱(i)을 웹(web)으로 실행

| 대상 | 뜻 | 대상 | 뜻 |
|---|---|---|---|
| `api` | 백엔드 | `db` | 데이터베이스 |
| `web` | 관리자·강사 웹 | `mig` | 마이그레이션 |
| `c` | 고객 앱 | `dock` | Docker |
| `i` | 강사 앱 | `git` | 브랜치·배포 |
| `aws` | AWS 도구 | `stg` / `prod` | Copilot 환경 |

예외: `help`, `check`(전체 검증), `grep`

---

## 1. 실행

```bash
make api        # 백엔드 개발 서버 (backend/.env 사용, reload)
make web        # 관리자·강사 웹 (Next.js)
make cweb       # 고객 앱 (브라우저)
make ctunnel    # 고객 앱 (실기기, QR)
make iweb       # 강사 앱 (브라우저, 8082)
make itunnel    # 강사 앱 (실기기, QR)
```

## 2. 검사·테스트 (로컬 DB, 원격 연결 없음)

PR 전에는 `make check` 를 통과시킵니다.

```bash
make check      # 아래 4개 전부
make apitest    # 백엔드: 로컬 DB 새로 만들기 → alembic check → pytest
make webcheck   # 웹: lint + 타입 검사
make ccheck     # 고객 앱 타입 검사
make icheck     # 강사 앱 타입 검사

make apitest ARGS="-k calendar"   # 일부 테스트만
```

* 로컬 DB는 Docker 컨테이너 `crm-local-db`(127.0.0.1:55433)로 자동 실행됩니다.
* 로컬 검증 설정은 `backend/scripts/local_env.sh`(더미 값)이며 `backend/.env` 는 쓰지 않습니다.

### 원클릭 로컬 검증

```bash
make apiverify
```

* 동작: 로컬 DB(`crm_verify`) 준비 → 서버 실행 → 관리자·강사·고객 토큰 발급(로컬 더미 서명) → 강사 승인 → `run_flow.sh`(캘린더·슬롯·예약·철회 14단계) → 서버 종료

### 부하 테스트 (로컬 DB 전용)

```bash
# 처음 한 번: Locust 를 앱 의존성과 따로 설치
python3 -m venv backend/loadtest/.venv && backend/loadtest/.venv/bin/pip install -r backend/loadtest/requirements.txt

make loadseed    # 로컬 crm_load DB 를 새로 만들고 더미 데이터 넣기 (강사 20·고객 500·예약 약 1만 건)
make apiload     # 전체 측정 (약 30분): 지연 없음/DB 왕복 77ms × 커넥션 풀/NullPool × 사용자 10·50·100명 × 2분
make apiload NET=latency POOLS=pool STAGES="10" DURATION=30s   # 일부만
```

* 원격 DB(개발·데모 Supabase)에는 부하를 걸지 않는다. `backend/scripts/local_env.sh` 의 로컬 DB 만 쓴다
* 지연 조건은 toxiproxy 컨테이너(`crm-load-proxy`)로 만든다. 측정 서버에서만 요청 제한을 끈다 (가상 사용자 전원이 같은 IP)
* 결과: `backend/.tmp/loadtest/` (Locust CSV), 끝나면 엔드포인트별 p50·p95·p99·실패율 표를 출력한다. 기록: `docs/worklog/load-test.md`

## 3. 실행 중인 서버 점검 (실제 Supabase)

* 실제 Supabase 로그인·S3 검증은 실제 계정·자격 증명이 필요하다 (`make apitoken` 으로 토큰 발급)

```bash
make apitoken   # 실제 Supabase 계정으로 access token 발급 (대화형)
make apiflow    # BASE_URL, HOST_TOKEN, GUEST_TOKEN, HOST_ID 를 export 한 뒤 주요 흐름 실행
make apismoke   # 예약 스모크 테스트 (API_URL, SUPABASE_URL, SUPABASE_ANON_KEY 필요)
```

## 4. 데이터베이스

```bash
make dbup       # 로컬 Postgres 컨테이너 시작
make dbdown     # 로컬 Postgres 컨테이너 중지
make dbcheck    # backend/.env 의 DB 연결 확인
make dbschema   # 모델 테이블·컬럼과 DB 비교
make dbreset    # 로컬 DB만 초기화 (호스트가 localhost 가 아니면 거부, DB 이름 입력 확인)
```

* 개발 데이터: `backend/scripts/seed_dev_data.sql` 을 psql 로 실행

## 5. 마이그레이션 (backend/.env 의 DB 대상)

```bash
make mignew M="message"   # 새 리비전 (autogenerate 결과는 한 줄씩 검토)
make migup                # head 까지 적용
make migcur               # 현재 리비전
make migheads             # head 목록
make migcheck             # 모델 ↔ DB 불일치 확인 (읽기 전용)
```

* 원격 DB(Supabase)에 `migup` 은 승인 후에만 실행합니다 (CLAUDE.md §9).

## 6. Docker (backend/Dockerfile, compose.yaml)

Docker 만 있으면 백엔드를 한 번에 띄울 수 있다. Python·패키지 설치가 필요 없고, 로컬 전용 더미 값으로 뜬다 (원격 DB·AWS 에 연결하지 않는다).

```bash
docker compose up               # DB → 마이그레이션 → 백엔드 (http://localhost:8000/docs)
make dockup                     # 같은 일을 백그라운드로 띄우고 준비될 때까지 기다림
make dockup AUTH=1              # 가짜 인증 서버도 함께 (앱·웹에서 로그인까지. 인증 코드 123456, 로컬 전용)
make docktest                   # 테스트 이미지 안에서 마이그레이션 → 모델 검사 → pytest (CI 와 같은 명령)
make dockdown                   # 내리기 (V=1 이면 로컬 DB 데이터도 삭제)
```

이미지는 단계를 나눠 빌드한다 (`backend/Dockerfile`).

| 단계 | 내용 |
|---|---|
| `builder` | 컴파일러와 poetry 로 패키지를 가상환경에 설치 |
| `test` | 테스트용 패키지와 테스트 코드 포함 (CI·`make docktest`) |
| `runtime` | 실행에 필요한 것만. 일반 사용자(uid 10001)로 실행, poetry·컴파일러·테스트 코드 없음. 배포는 이 단계를 쓴다 |

가짜 인증 서버(`tools/ui-check/mock_supabase.py`)는 어떤 이메일이든 로그인시켜 주는 로컬 전용 프로그램이다. `--profile auth` 를 붙였을 때만 뜨고, 배포 설정에는 들어가지 않는다.

```bash
make dockbuild                  # 실행용 이미지 빌드 (IMAGE=crm-backend)
make dockrun                    # 이미지 실행 (:8000 → 8080, backend/.env)
make dockdev                    # ./backend 를 마운트하고 자동 reload
make dockps                     # 'crm-backend' 이름이 포함된 컨테이너 조회
make dockstop ID=<container>    # 특정 컨테이너 정지
```

## 7. Git · 배포

```bash
make gitbranch        # staging 최신화 → 브랜치 삭제(로컬+원격) → 새 브랜치 생성 (대화형)
make gitci            # 빈 커밋으로 CI 실행
make gitpr            # staging → main Release PR 생성
make gitrelease       # 최신 main 에 버전 태그(vX.Y.Z) 생성·push → 원래 브랜치 복귀
make gitrollbackdry   # 태그로 롤백할 때 바뀌는 파일 미리보기 (변경 없음)
make gitrollback      # [위험] main 을 태그 내용으로 되돌리는 새 커밋 → push (배포 실행)
```

* 배포는 태그가 아니라 **main push** 로 실행됩니다. `gitrelease` 의 태그는 롤백 기준점입니다.

## 8. 문자열 검색

```bash
make grep Q="검색어"   # .venv·.git·node_modules, env·pem·key 파일 제외
```

## 9. AWS · Copilot

```bash
make awsinstall   # AWS CLI / Copilot 설치
make awscheck     # 버전 확인
make awswho       # 현재 AWS 계정 확인
make awsenvs      # Copilot 환경 목록

make stgstatus    # staging 서비스 상태
make stglogs      # staging 로그 (follow)
make stgexec      # staging 컨테이너 접속
make stgdeploy    # staging 수동 배포
make stgalarm     # staging ALB/TG suffix (CloudWatch)

make prodstatus
make prodlogs
make proddeploy   # 주의: 수동 prod 배포
make prodalarm
```
