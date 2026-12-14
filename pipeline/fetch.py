"""原本を data/raw/ に取得する。取得済みのファイルは再取得しない。

    uv run python -m pipeline.fetch
"""

from __future__ import annotations

import csv
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from pipeline.common import INTERIM, RAW, TN, TRAIN_EDITIONS, raw_dir

OFFICIAL = "https://www.hakone-ekiden.jp"
USER_AGENT = "hakone-sim-fetch/0.1"
INTERVAL_SEC = 1.5


def targets() -> list[tuple[str, Path]]:
    out: list[tuple[str, Path]] = []
    for ed in TRAIN_EDITIONS:
        for section in range(1, 11):
            url = f"{OFFICIAL}/record/tournament-section.php?tn={TN[ed]}&section={section}"
            out.append((url, raw_dir(ed) / f"section_{section:02d}.html"))
        url = f"{OFFICIAL}/record/tournament-detail.php?tn={TN[ed]}"
        out.append((url, raw_dir(ed) / "detail.html"))
        title = urllib.parse.quote(f"第{ed}回東京箱根間往復大学駅伝競走")
        out.append((f"https://ja.wikipedia.org/wiki/{title}", raw_dir(ed) / "wikipedia.html"))
    out += [
        (
            f"{OFFICIAL}/_assets/2026/103hakone_competition%20implementation%20guidelines.pdf",
            raw_dir(103) / "guidelines.pdf",
        ),
        (f"{OFFICIAL}/_assets/2026/103hakone_yoko1109.pdf", raw_dir(103) / "yoko.pdf"),
        (f"{OFFICIAL}/course/", raw_dir(103) / "course.html"),
        (f"{OFFICIAL}/record/section-ranking.php", raw_dir(103) / "section_ranking.html"),
    ]
    # 区間ごとの高低差の図（pipeline.elevation が標高を読み取る）
    out += [(f"{OFFICIAL}/_assets/images/img_height_{s:02d}.jpg", raw_dir(103) / "height" / f"{s:02d}.jpg")
            for s in range(1, 11)]
    return out


def team_page_targets() -> list[tuple[str, Path]]:
    """conflicts.csv に載った大学の、公式の大学別ページ。裁定と欠落の補完に使う。"""
    conflicts = INTERIM / "conflicts.csv"
    if not conflicts.exists():
        return []
    with conflicts.open(encoding="utf-8", newline="") as f:
        wanted = {(int(r["edition"]), r["university"]) for r in csv.DictReader(f)}
    out = []
    for edition, university in sorted(wanted):
        ids = university_ids(edition)
        if university in ids:
            url = f"{OFFICIAL}/record/tournament-university.php?university_id={ids[university]}&tn={TN[edition]}"
            out.append((url, raw_dir(edition) / f"team_{ids[university]}.html"))
    return out


def university_ids(edition: int) -> dict[str, str]:
    ids: dict[str, str] = {}
    for path in raw_dir(edition).glob("section_*.html"):
        html = path.read_text(encoding="utf-8")
        for uid, name in re.findall(r'university_id=(\d+)&(?:amp;)?tn=\d+">\s*([^<\s]+)\s*</a>', html):
            ids[name] = uid
    return ids


def main() -> int:
    failed: list[tuple[str, Path, str]] = []
    for url, path in targets() + team_page_targets():
        if path.exists() and path.stat().st_size > 0:
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=60) as response:
                path.write_bytes(response.read())
            print(f"ok    {path.relative_to(RAW)}")
        except OSError as error:
            failed.append((url, path, str(error)))
            print(f"FAIL  {path.relative_to(RAW)}: {error}")
        time.sleep(INTERVAL_SEC)

    if failed:
        print("\n取得できなかった資料（ダウンロードして保存してください）:")
        for url, path, _ in failed:
            print(f"  {url}\n    -> {path}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
