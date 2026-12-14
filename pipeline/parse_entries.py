"""16名エントリーPDFから選手と持ちタイムを取り出す。

    uv run python -m pipeline.parse_entries

出力: data/interim/{回}/entries.csv

生年月日・年齢などの、予想に使わない個人情報は取り出さない。
"""

from __future__ import annotations

import re
import sys
import unicodedata

import pdfplumber

from pipeline.common import TARGET_EDITION, TRAIN_EDITIONS, interim_dir, parse_time, raw_dir, write_csv

ENTRY_FIELDS = [
    "edition", "team_no", "university", "school", "runner", "kana", "grade", "captain",
    "high_school", "pb_5000", "pb_10000", "pb_half", "notes",
]
# 読み違いを検出するための範囲（秒）。外れた値は null にして notes に残す
PB_RANGE = {"pb_5000": (750, 1020), "pb_10000": (1590, 2100), "pb_half": (3450, 4800)}
OPEN_TEAM = "関東学生連合"


def parse_pb(cell: str) -> tuple[float | None, str]:
    """'29 : 30 . 36' を秒にする。空欄（' : . '）は (None, '')。読めなければ原文を返す。"""
    text = re.sub(r"\s+", "", unicodedata.normalize("NFKC", cell or ""))
    if not text.strip(":."):
        return None, ""
    seconds = parse_time(text.lstrip(":"))  # 1時間未満は ":59:30" の形
    return (None, text) if seconds is None else (round(seconds, 2), "")


def check_range(key: str, value: float | None) -> bool:
    low, high = PB_RANGE[key]
    return value is None or low <= value <= high


def column_map(header: list[str]) -> dict[str, int]:
    names = [re.sub(r"\s+", "", unicodedata.normalize("NFKC", h or "")) for h in header]
    cols: dict[str, int] = {}
    for i, name in enumerate(names):
        if name == "駅伝主将":
            cols["captain"] = i
        elif name == "氏名":
            cols["runner"] = i
        elif name == "フリガナ":
            cols["kana"] = i
        elif name == "学年":
            cols["grade"] = i
        elif name == "大学名":
            cols["school"] = i
        elif name == "出身校":
            cols["high_school"] = i
        elif name.startswith("★5000m"):
            # 第98・99回: 1欄で、★が付けば5000m、なければ10000m。印と記録で2セル
            cols["mark"], cols["pb_track"] = i, i + 1
        elif name.startswith("5000m"):
            cols["pb_5000"] = i
        elif name.startswith("10000m"):
            cols["pb_10000"] = i
        elif name.startswith("ハーフ"):
            cols["pb_half"] = i
    missing = {"runner", "grade", "pb_half"} - cols.keys()
    if missing or not ({"pb_track"} <= cols.keys() or {"pb_5000", "pb_10000"} <= cols.keys()):
        raise ValueError(f"表の見出しが想定と違う: {names}")
    return cols


def parse_title(text: str) -> tuple[int, str]:
    for line in text.split("\n"):
        m = re.match(r"\s*(\d{1,2})\.\s*(\S+)", line)
        if m:
            name = m.group(2)
            return int(m.group(1)), OPEN_TEAM if name.startswith(OPEN_TEAM) else name
    raise ValueError("大学名の行が見つからない")


def parse_edition(edition: int) -> list[dict]:
    rows: list[dict] = []
    with pdfplumber.open(raw_dir(edition) / "entry16.pdf") as pdf:
        for page in pdf.pages:
            team_no, university = parse_title(page.extract_text())
            table = page.extract_tables()[0]
            cols = column_map(table[0])

            for record in table[1:]:
                def cell(key: str) -> str:
                    return " ".join((record[cols[key]] or "").split()) if key in cols else ""

                if not cell("runner"):
                    continue
                notes: list[str] = []
                pbs: dict[str, float | None] = {"pb_5000": None, "pb_10000": None, "pb_half": None}
                sources = {k: k for k in pbs if k in cols}
                if "pb_track" in cols:
                    sources["pb_5000" if cell("mark") == "★" else "pb_10000"] = "pb_track"
                    notes.append("持ちタイム欄は5000mか10000mの一方のみ")
                for key, source in sources.items():
                    value, unread = parse_pb(cell(source))
                    if unread:
                        notes.append(f"{key} が読めない: {unread}")
                    elif not check_range(key, value):
                        notes.append(f"{key} が範囲外のため除外: {cell(source)}")
                        value = None
                    pbs[key] = value
                rows.append({
                    "edition": edition,
                    "team_no": team_no,
                    "university": university,
                    "school": cell("school") or (university if university != OPEN_TEAM else ""),
                    "runner": unicodedata.normalize("NFKC", cell("runner")),
                    "kana": unicodedata.normalize("NFKC", cell("kana")),
                    "grade": int(cell("grade")) if cell("grade").isdigit() else None,
                    "captain": cell("captain") in ("〇", "○", "◯"),
                    "high_school": cell("high_school"),
                    **pbs,
                    "notes": "、".join(notes),
                })
    return rows


def main() -> int:
    for edition in (*TRAIN_EDITIONS, TARGET_EDITION):
        rows = parse_edition(edition)
        write_csv(interim_dir(edition) / "entries.csv", ENTRY_FIELDS, rows)
        teams = len({r["university"] for r in rows})
        out_of_range = sum("範囲外" in r["notes"] or "読めない" in r["notes"] for r in rows)
        print(f"第{edition}回: {len(rows)} 人 / {teams} チーム、読めない・範囲外 {out_of_range} 件")
    return 0


if __name__ == "__main__":
    sys.exit(main())
