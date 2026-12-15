"""フロント用の JSON を web/public/data/ に出力する（model.json は pipeline.model が出力する）。

    uv run python -m pipeline.export_web
"""

from __future__ import annotations

import json
import re
import sys

from bs4 import BeautifulSoup

from pipeline.common import (
    PROCESSED, ROOT, TARGET_EDITION, interim_dir, normalize_name, parse_time, raw_dir, read_csv,
)

OUT = ROOT / "web" / "public" / "data"

# 略称と帯の色。大学の公式色そのものではなく、見分けやすさを優先した表示用の色
TEAMS = {
    "青山学院大学": ("青学大", "#1f9d55"),
    "國學院大學": ("國學院", "#8e2a8b"),
    "順天堂大学": ("順大", "#2f6fd6"),
    "早稲田大学": ("早大", "#a8324a"),
    "中央大学": ("中大", "#d7263d"),
    "駒澤大学": ("駒大", "#7b4fb8"),
    "城西大学": ("城西大", "#f28c28"),
    "創価大学": ("創価大", "#2a4bd7"),
    "帝京大学": ("帝京大", "#e5533d"),
    "日本大学": ("日大", "#e86a9a"),
    "東洋大学": ("東洋大", "#5b6b8c"),
    "中央学院大学": ("中学大", "#c9a227"),
    "東海大学": ("東海大", "#1d8fe1"),
    "専修大学": ("専大", "#4caf7d"),
    "東京農業大学": ("東農大", "#2e8b57"),
    "山梨学院大学": ("山学大", "#3fb8af"),
    "大東文化大学": ("大東大", "#5cbf3a"),
    "神奈川大学": ("神大", "#3aa0c9"),
    "日本体育大学": ("日体大", "#9fd3f0"),
    "法政大学": ("法大", "#f2a541"),
    "関東学生連合": ("学連", "#8a93a0"),
}

# 第103回の開催要項（区間・距離）と競技実施要項（繰り上げ・復路スタート）
SECTION_COURSE = [
    (1, 21.3, "大手町", "鶴見"), (2, 23.1, "鶴見", "戸塚"), (3, 21.4, "戸塚", "平塚"),
    (4, 20.9, "平塚", "小田原"), (5, 20.8, "小田原", "芦ノ湖"), (6, 20.8, "芦ノ湖", "小田原"),
    (7, 21.3, "小田原", "平塚"), (8, 21.4, "平塚", "戸塚"), (9, 23.1, "戸塚", "鶴見"),
    (10, 23.0, "鶴見", "大手町"),
]
RULES = {
    # 中継所（その区間の終わり）で、先頭の通過からこの秒数を超えて遅れたら次走者が出発する
    "kuriageSec": {"1": 600, "2": 600, "3": 900, "4": 900, "6": 1200, "7": 1200, "8": 1200, "9": 1200},
    # 復路は往路1位から10分以内が時差出発、それ以外は10分後に一斉出発
    "returnStartCapSec": 600,
}


def write(name: str, data) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / name
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{name}: {path.stat().st_size / 1024:.1f} KB")


def person_key(name: str) -> str:
    """回をまたいだ同一人物の照合キー。外国出身選手は回によって姓名の順が入れ替わる。"""
    return "".join(sorted(normalize_name(p) for p in re.split(r"[\s　・]+", name) if p))


def number(text: str) -> float | None:
    return float(text) if text else None


def section_records() -> dict[int, dict]:
    """区間別歴代ランキングの1位。"""
    soup = BeautifulSoup((raw_dir(TARGET_EDITION) / "section_ranking.html").read_text(encoding="utf-8"), "html.parser")
    for tr in soup.find("table").find_all("tr"):
        cells = tr.find_all("td")
        if len(cells) != 11 or cells[0].get_text(strip=True) != "1":  # 順位 + 1〜10区
            continue
        records = {}
        for section, cell in enumerate(cells[1:], start=1):
            text = " ".join(cell.get_text(" ", strip=True).split())
            m = re.match(r"(\d{4})年\s+(\S+)\s+\d年\s+(.+?)\s+((?:\d時間)?\d+分\d+秒)", text)
            if not m:
                raise ValueError(f"{section}区の区間記録が読めない: {text}")
            records[section] = {
                "year": int(m.group(1)), "university": m.group(2), "runner": m.group(3), "time": parse_time(m.group(4)),
            }
        return records
    raise ValueError("区間別ランキングの表が見つからない")


def lineup(teams: list[dict], players: dict[str, list[dict]]) -> dict[str, list[str | None]]:
    """区間エントリー・当日変更。data/interim/103/lineup.csv（university, section, runner）があれば読む。"""
    path = interim_dir(TARGET_EDITION) / "lineup.csv"
    if not path.exists():
        return {}
    ids = {normalize_name(t["name"]): t["id"] for t in teams}

    def flat(name: str) -> str:
        return re.sub(r"\s", "", normalize_name(name))

    out: dict[str, list[str | None]] = {}
    for r in read_csv(path):
        team_id = ids[normalize_name(r["university"])]
        # 姓と名の間の空白はあってもなくてもよい
        found = [p["id"] for p in players[team_id]
                 if person_key(p["name"]) == person_key(r["runner"]) or flat(p["name"]) == flat(r["runner"])]
        if len(found) != 1:
            raise ValueError(f"16名エントリーにいない選手: {r['university']} {r['runner']}")
        out.setdefault(team_id, [None] * 10)[int(r["section"]) - 1] = found[0]
    return out


def last_year(teams: list[dict]) -> dict[str, list[dict | None]]:
    """前回大会の同じ大学の実走者（大学ID → 1〜10区）。出場していない大学は含めない。"""
    ids = {normalize_name(t["name"]): t["id"] for t in teams}
    out: dict[str, list[dict | None]] = {}
    for r in read_csv(PROCESSED / "dataset.csv"):
        team_id = ids.get(normalize_name(r["university"]))
        if team_id is None or int(r["edition"]) != TARGET_EDITION - 1:
            continue
        out.setdefault(team_id, [None] * 10)[int(r["section"]) - 1] = {
            "runner": r["runner"],
            "time": float(r["section_time"]) if r["section_time"] else None,
            "rank": int(r["section_rank"]) if r["section_rank"] else None,
        }
    return out


def main() -> int:
    entries = read_csv(interim_dir(TARGET_EDITION) / "entries.csv")
    past: dict[tuple[str, str], list[dict]] = {}
    for r in read_csv(PROCESSED / "dataset.csv"):
        past.setdefault((person_key(r["runner"]), normalize_name(r["school"])), []).append(r)

    teams, players, history = [], {}, {}
    for e in entries:
        university = e["university"]
        team_id = e["team_no"]
        if team_id not in players:
            short, color = TEAMS[university]
            teams.append({"id": team_id, "name": university, "short": short, "color": color,
                          "open": university == "関東学生連合"})
            players[team_id] = []
        player_id = f"{team_id}-{len(players[team_id]) + 1}"
        grade = int(e["grade"]) if e["grade"] else None
        player = {
            "id": player_id, "name": e["runner"], "kana": e["kana"], "grade": grade,
            "pb5000": number(e["pb_5000"]), "pb10000": number(e["pb_10000"]), "pbHalf": number(e["pb_half"]),
        }
        if e["captain"] == "True":
            player["captain"] = True
        if university == "関東学生連合":
            player["school"] = e["school"]
        players[team_id].append(player)

        runs = [
            {"edition": int(r["edition"]), "section": int(r["section"]), "time": float(r["section_time"]),
             "rank": int(r["section_rank"]) if r["section_rank"] else None}
            for r in past.get((person_key(e["runner"]), normalize_name(e["school"])), [])
            if not grade or not r["grade"] or float(r["grade"]) <= grade
        ]
        if runs:
            history[player_id] = sorted(runs, key=lambda x: -x["edition"])

    records = section_records()
    elevation_path = PROCESSED / "elevation.json"
    elevation = json.loads(elevation_path.read_text(encoding="utf-8")) if elevation_path.exists() else {}
    course = {
        "edition": TARGET_EDITION,
        "sections": [
            {"section": s, "km": km, "from": start, "to": end, "record": records[s],
             **({"profile": elevation[str(s)]["m"], "marks": elevation[str(s)]["marks"]} if str(s) in elevation else {})}
            for s, km, start, end in SECTION_COURSE
        ],
        "rules": RULES,
    }
    write("teams.json", teams)
    write("entries.json", players)
    write("history.json", history)
    write("course.json", course)
    write("lineup.json", lineup(teams, players))
    write("lastyear.json", last_year(teams))
    print(f"チーム {len(teams)}、選手 {sum(map(len, players.values()))}、過去に出走した選手 {len(history)}")
    for s, r in records.items():
        print(f"  {s}区記録 {r['time'] // 3600:.0f}:{r['time'] % 3600 // 60:02.0f}:{r['time'] % 60:02.0f} "
              f"{r['year']} {r['university']} {r['runner']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
