# 약관·개인정보처리방침 저장소: documents/ 의 글 파일을 읽어 화면이 그릴 수 있는 모양으로 바꾼다 (DB 를 쓰지 않는다)
#
# 글 파일 형식 (마크다운의 일부만 쓴다)
#   맨 위에 "title: 제목", "version: 0.1" → 빈 줄 → 본문
#   "## 제목" 구역 시작 / "- 항목" 목록 / "| a | b |" 표 (둘째 줄 "| --- |" 는 구분선) / 그 밖의 줄은 문단
#   "{{이름}}" 은 operator.py 의 값으로 바뀐다
import re
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException

from app.domains.legal.operator import OPERATOR
from app.domains.legal.schemas import LegalBlock, LegalDocument, LegalDocumentSummary, LegalSection

DOCUMENTS_DIR = Path(__file__).parent / "documents"
KEYS = ("terms", "privacy")  # 목록에 보이는 순서
_PLACEHOLDER = re.compile(r"\{\{(\w+)\}\}")


def _fill(text: str) -> str:
    """{{이름}} 을 운영자 정보로 바꾼다. 모르는 이름이면 문서를 잘못 쓴 것이라 바로 실패한다"""
    return _PLACEHOLDER.sub(lambda m: OPERATOR[m.group(1)], text)


def _cells(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def parse_document(key: str, raw: str) -> LegalDocument:
    head, _, body = raw.partition("\n\n")
    meta = dict(line.split(":", 1) for line in head.strip().splitlines())
    sections: list[LegalSection] = [LegalSection(heading=None, blocks=[])]

    def last_block(kind: str) -> LegalBlock | None:
        blocks = sections[-1].blocks
        return blocks[-1] if blocks and blocks[-1].type == kind else None

    previous_blank = True
    for line in _fill(body).splitlines():
        line = line.strip()
        if not line:
            previous_blank = True
            continue
        if line.startswith("## "):
            sections.append(LegalSection(heading=line[3:].strip(), blocks=[]))
        elif line.startswith("- "):
            block = None if previous_blank else last_block("list")
            if block is None:
                block = LegalBlock(type="list", items=[])
                sections[-1].blocks.append(block)
            block.items.append(line[2:].strip())
        elif line.startswith("|"):
            block = None if previous_blank else last_block("table")
            if block is None:
                sections[-1].blocks.append(LegalBlock(type="table", header=_cells(line), rows=[]))
            elif not set(line) <= set("|- :"):  # 구분선은 건너뛴다
                block.rows.append(_cells(line))
        else:
            sections[-1].blocks.append(LegalBlock(type="paragraph", text=line))
        previous_blank = False

    return LegalDocument(
        key=key,
        title=meta["title"].strip(),
        version=meta["version"].strip(),
        effective_date=OPERATOR["effective_date"],
        is_draft=any(value.startswith("[") for value in OPERATOR.values()),
        sections=[s for s in sections if s.blocks or s.heading],
    )


@lru_cache
def _load(key: str) -> LegalDocument:
    return parse_document(key, (DOCUMENTS_DIR / f"{key}.md").read_text(encoding="utf-8"))


class LegalRepository:
    """로그인 없이 읽는 공개 문서. 글 파일은 배포에 포함되고 서버가 떠 있는 동안 바뀌지 않으므로 한 번 읽어 둔다"""

    def list(self) -> list[LegalDocumentSummary]:
        return [LegalDocumentSummary(**_load(key).model_dump(exclude={"sections"})) for key in KEYS]

    def get_or_404(self, key: str) -> LegalDocument:
        if key not in KEYS:
            raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")
        return _load(key)
