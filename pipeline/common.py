"""パイプライン共通の定義。"""

from __future__ import annotations

import csv
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"
PROCESSED = ROOT / "data" / "processed"

TRAIN_EDITIONS = (98, 99, 100, 101, 102)
TARGET_EDITION = 103

# 公式サイトの大会ID（tn）。第102回は 105 ではなく 106。
TN = {98: 101, 99: 102, 100: 103, 101: 104, 102: 106}

# 照合時に同じ字とみなす異体字（左を右に寄せる）
_VARIANTS = str.maketrans(
    {
        "髙": "高",
        "﨑": "崎",
        "嵜": "崎",
        "濵": "浜",
        "濱": "浜",
        "邊": "辺",
        "邉": "辺",
        "齋": "斎",
        "齊": "斉",
        "澤": "沢",
        "廣": "広",
        "櫻": "桜",
        "德": "徳",
        "眞": "真",
        "瀨": "瀬",
        "龍": "竜",
        "國": "国",
        "槇": "槙",
        "豫": "予",
        "𠮷": "吉",
        "圓": "円",
        "將": "将",
        "栁": "柳",
        "桒": "桑",
    }
)


def raw_dir(edition: int) -> Path:
    return RAW / f"{edition:03d}"


def interim_dir(edition: int) -> Path:
    return INTERIM / f"{edition:03d}"


def day_of(section: int) -> str:
    return "往路" if section <= 5 else "復路"


def normalize_name(name: str) -> str:
    """選手名の照合キー。空白を除き、異体字を寄せる。表示には使わない。"""
    text = unicodedata.normalize("NFKC", name)
    text = re.sub(r"\s+", "", text)
    text = re.sub(r"[・･·]", "", text).translate(_VARIANTS)
    return text.replace("ヴァ", "バ").replace("ヴィ", "ビ").replace("ヴェ", "ベ").replace("ヴォ", "ボ")


def parse_time(text: str) -> float | None:
    """'1時間0分40秒'、'1:00:40'、'58分12秒' などを秒にする。読めなければ None。"""
    s = unicodedata.normalize("NFKC", text).strip()
    m = re.fullmatch(r"(?:(\d+)時間)?(\d+)分(\d+(?:\.\d+)?)秒", s)
    if not m:
        m = re.fullmatch(r"(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)", s)
    if not m:
        return None
    h, minutes, sec = m.groups()
    return int(h or 0) * 3600 + int(minutes) * 60 + float(sec)


def read_csv(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
