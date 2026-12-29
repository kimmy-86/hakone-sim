"""区間エントリーPDFから、画面の「反映」ボタンが使う名簿を書き出す。

    uv run python -m pipeline.official_lineup

入力: data/raw/103/section_entry.pdf
出力: web/public/data/official.json（大学ID → 1〜10区の選手ID）

選手は公開済みの teams.json / entries.json（16名エントリー）と照合する。
lineup.json（新しく作る予想の初期配置）は変えない。
"""

from __future__ import annotations

import json
import re
import sys
import unicodedata

import pdfplumber

from pipeline.common import ROOT, TARGET_EDITION, normalize_name, raw_dir

DATA = ROOT / "web" / "public" / "data"


def read_pdf(path) -> list[tuple[str, list[tuple[int, str, int]]]]:
    """[(大学名, [(区間, 氏名, 学年)])]。補欠は含めない。"""
    out = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            text = unicodedata.normalize("NFKC", page.extract_text())
            university = re.search(r"大学名\s+(\S+)", text).group(1).removesuffix("チーム")
            rows = []
            for table in page.extract_tables():
                if table[0][0] != "区間":
                    continue
                header = table[0]
                name, grade = header.index("氏名"), header.index("学年")
                rows += [(int(r[0]), r[name], int(r[grade])) for r in table[1:]]
            out.append((university, rows))
    return out


def main() -> int:
    teams = json.loads((DATA / "teams.json").read_text(encoding="utf-8"))
    players = json.loads((DATA / "entries.json").read_text(encoding="utf-8"))
    ids = {normalize_name(t["name"]): t["id"] for t in teams}

    lineup: dict[str, list[str]] = {}
    errors = []
    for university, rows in read_pdf(raw_dir(TARGET_EDITION) / "section_entry.pdf"):
        team_id = ids[normalize_name(university)]
        if [r[0] for r in rows] != list(range(1, 11)):
            errors.append(f"{university}: 1〜10区がそろっていない")
            continue
        for section, runner, grade in rows:
            found = [p["id"] for p in players[team_id]
                     if normalize_name(p["name"]) == normalize_name(runner) and p["grade"] == grade]
            if len(found) != 1:
                errors.append(f"〔要確認〕{university} {section}区 {runner}（{grade}年）")
                continue
            lineup.setdefault(team_id, []).append(found[0])
    if errors or len(lineup) != len(teams):
        print("\n".join(errors) or "大学が足りない", file=sys.stderr)
        return 1
    (DATA / "official.json").write_text(json.dumps(lineup, separators=(",", ":")), encoding="utf-8")
    print(f"{len(lineup)}チーム、{sum(map(len, lineup.values()))}区間を書き出した")
    return 0


if __name__ == "__main__":
    sys.exit(main())
