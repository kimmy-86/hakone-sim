"""往路の結果を、画面の「往路の結果を反映」ボタンが使うJSONに書き出す。

    uv run python -m pipeline.day1_results

入力（data/raw/103/）:
  section_entry.pdf           区間エントリー（走者番号 → 氏名）
  day1/s020.json〜s060.json   速報の区間記録（鶴見〜芦ノ湖）
  day1/103hakone_*.PDF        関東学連の区間記録（あれば照合し、食い違えば公式を採る）
出力: web/public/data/day1.json
  legs  大学ID → 1〜5区の [選手ID, 秒]
  order 往路の順位（同タイムは到着順）に並べた大学ID
"""

from __future__ import annotations

import json
import re
import sys
import unicodedata

import pdfplumber

from pipeline.common import ROOT, TARGET_EDITION, normalize_name, raw_dir

DATA = ROOT / "web" / "public" / "data"
STATIONS = ("020", "030", "040", "050", "060")
OFFICIAL = ("ikku", "niku", "sanku", "yonku", "goku")


def seconds(text: str) -> int:
    return sum(int(x) * 60**i for i, x in enumerate(reversed(text.split(":"))))


def team_name(text: str) -> str:
    return normalize_name(text.removesuffix("チーム"))


def entry_names(path, ids) -> dict[tuple[str, int], str]:
    """(大学ID, 区間エントリーの番号) → 氏名。補欠を含む。"""
    out = {}
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            text = unicodedata.normalize("NFKC", page.extract_text())
            team_id = ids[team_name(re.search(r"大学名\s+(\S+)", text).group(1))]
            for table in page.extract_tables():
                if table[0][0] in ("区間", "補欠"):
                    name = table[0].index("氏名")
                    out.update({(team_id, int(r[0])): r[name] for r in table[1:]})
    return out


def official_time(lines: list[str], keys: list[str]) -> int | None:
    for line in lines:
        flat = normalize_name(line)
        if any(k in flat for k in keys):
            times = re.findall(r"\d?:?\d{1,2}:\d{2}", line)
            if times:
                return seconds(times[-1])
    return None


def main() -> int:
    teams = json.loads((DATA / "teams.json").read_text(encoding="utf-8"))
    players = json.loads((DATA / "entries.json").read_text(encoding="utf-8"))
    ids = {team_name(t["name"]): t["id"] for t in teams}
    raw = raw_dir(TARGET_EDITION)
    names = entry_names(raw / "section_entry.pdf", ids)

    results: dict[str, list] = {t["id"]: [] for t in teams}
    totals: dict[str, int] = {t["id"]: 0 for t in teams}
    errors = []
    for section, (station, official) in enumerate(zip(STATIONS, OFFICIAL), 1):
        record = json.loads((raw / "day1" / f"s{station}.json").read_text(encoding="utf-8-sig"))["RECORD"]
        pdf_path = raw / "day1" / f"103hakone_{official}.PDF"
        lines = None
        if pdf_path.exists():
            with pdfplumber.open(pdf_path) as pdf:
                lines = pdf.pages[0].extract_text().splitlines()
        else:
            print(f"{section}区: 公式の区間記録がないので速報のみ")
        for row in record["KOJIN"]:
            team_id = ids[team_name(row["TEAM_NAME"])]
            name = names[team_id, int(row["RUNNER_ID"])]
            found = [p["id"] for p in players[team_id] if normalize_name(p["name"]) == normalize_name(name)]
            if len(found) != 1:
                errors.append(f"〔要確認〕{row['TEAM_NAME']} {section}区 {name}")
                continue
            if normalize_name(name) != normalize_name(row["RUNNER_NAME"]):
                print(f"表記の違い {section}区 {row['TEAM_NAME']}: 速報 {row['RUNNER_NAME']} / エントリー {name}")
            time = seconds(row["KUKAN_TIME"])
            if lines:
                keys = [normalize_name(name), normalize_name(row["RUNNER_NAME"].split(".")[-1])]
                checked = official_time(lines, keys)
                if checked is None:
                    errors.append(f"〔要確認〕公式に見つからない: {section}区 {name}")
                elif checked != time:
                    print(f"食い違い {section}区 {name}: 速報 {time} / 公式 {checked}（公式を採用）")
                    time = checked
            results[team_id].append([found[0], time])
            totals[team_id] += time
        for row in record["SOGOU"]:
            team_id = ids[team_name(row["TEAM_NAME"])]
            if totals[team_id] != seconds(row["SOGO_TIME"]):
                errors.append(f"〔要確認〕通算が合わない: {section}区 {row['TEAM_NAME']}")

    errors += [f"〔要確認〕区間がそろわない: {t}" for t, legs in results.items() if len(legs) != 5]
    order = [ids[team_name(r["TEAM_NAME"])] for r in sorted(record["SOGOU"], key=lambda r: int(r["SOGOU_JUNI"]) if r["SOGOU_JUNI"].isdigit() else 99)]
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    (DATA / "day1.json").write_text(json.dumps({"legs": results, "order": order}, separators=(",", ":")), encoding="utf-8")
    print(f"{len(results)}チーム、{sum(map(len, results.values()))}区間を書き出した")
    return 0


if __name__ == "__main__":
    sys.exit(main())
