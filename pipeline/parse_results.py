"""区間成績（公式）を CSV にし、Wikipedia と照合して往路・復路の合計で検算する。

    uv run python -m pipeline.parse_results

出力:
    data/interim/{回}/results.csv
    data/interim/conflicts.csv
"""

from __future__ import annotations

import csv
import re
import sys
import unicodedata
from pathlib import Path

from bs4 import BeautifulSoup, Tag

from pipeline.common import INTERIM, TRAIN_EDITIONS, day_of, interim_dir, normalize_name, parse_time, raw_dir
from pipeline.fetch import university_ids

OPEN_TEAM = "関東学生連合"
RESULT_FIELDS = [
    "edition", "day", "section", "university", "runner", "grade",
    "section_time", "section_rank", "finished", "runner_id", "notes",
]
CONFLICT_FIELDS = ["edition", "section", "university", "field", "official", "wikipedia", "notes"]


def _soup(path: Path) -> BeautifulSoup:
    return BeautifulSoup(path.read_text(encoding="utf-8"), "html.parser")


def parse_official_section(path: Path, edition: int, section: int) -> list[dict]:
    body = _soup(path).find("table").find("tbody")
    rows = []
    for tr in body.find_all("tr"):
        cells = tr.find_all("td")
        rank, university, runner, time_text, _total = (c.get_text(" ", strip=True) for c in cells)
        m = re.match(r"(\d)年\s*(.+)", runner)
        grade, name = (int(m.group(1)), m.group(2)) if m else (None, runner)
        link = cells[2].find("a")
        rid = re.search(r"rid=(\d+)", link["href"]) if link else None
        seconds = parse_time(time_text)
        notes = []
        if grade is None:
            notes.append("学年の記載なし")
        if seconds is None:
            notes.append(f"区間タイムなし（公式の表記: {time_text or '空欄'}）")
        rows.append({
            "edition": edition,
            "day": day_of(section),
            "section": section,
            "university": university,
            "runner": " ".join(name.split()),
            "grade": grade,
            "section_time": seconds,
            "section_rank": int(rank) if rank.isdigit() else None,
            "finished": seconds is not None,
            "runner_id": rid.group(1) if rid else None,
            "notes": "、".join(notes),
        })
    return rows


def _grid(table: Tag) -> list[list[str]]:
    """rowspan / colspan を展開して、表を行×列の文字列にする。"""
    grid: list[list[str]] = []
    pending: dict[int, tuple[int, str]] = {}
    for tr in table.find_all("tr"):
        if tr.find_parent("table") is not table:
            continue
        row: list[str] = []
        cells = iter(tr.find_all(["th", "td"], recursive=False))
        cell = next(cells, None)
        col = 0
        while cell is not None or any(c >= col for c in pending):
            if col in pending:
                left, text = pending.pop(col)
                row.append(text)
                if left > 1:
                    pending[col] = (left - 1, text)
                col += 1
                continue
            if cell is None:
                row.append("")
                col += 1
                continue
            for sup in cell.find_all("sup"):
                sup.decompose()
            text = cell.get_text(" ", strip=True)
            for _ in range(int(cell.get("colspan", 1))):
                row.append(text)
                if int(cell.get("rowspan", 1)) > 1:
                    pending[col] = (int(cell["rowspan"]) - 1, text)
                col += 1
            cell = next(cells, None)
        grid.append(row)
    return grid


def parse_wikipedia_sections(path: Path) -> list[list[dict]]:
    """区間成績の表を1区から順に返す。"""
    sections = []
    for table in _soup(path).find_all("table"):
        if table.find("table"):
            continue
        grid = _grid(table)
        if not grid:
            continue
        head = [unicodedata.normalize("NFKC", c).replace(" ", "") for c in grid[0]]
        if not ("区間順位" in head and "選手名" in head and "区間記録" in head):
            continue
        i_name, i_time, i_rank = head.index("選手名"), head.index("区間記録"), head.index("区間順位")
        i_univ = max(i for i, h in enumerate(head) if h == "No./大学名")
        rows = []
        for r in grid[1:]:
            if len(r) <= max(i_name, i_time, i_univ):
                continue
            if r[i_name] in ("", "選手名"):
                continue  # 表の中で繰り返される見出し行
            university = re.sub(r"[（(].*", "", r[i_univ]).replace(" ", "")
            rows.append({
                "university": university,
                "runner": r[i_name],
                "section_time": parse_time(r[i_time].replace(" ", "")),
                "section_rank": int(r[i_rank]) if r[i_rank].isdigit() else None,
                "raw_time": r[i_time],
                "grade": next((int(r[i]) for i, h in enumerate(head) if h == "学年" and r[i].isdigit()), None),
            })
        sections.append(rows)
    return sections


def same_runner(official: str, wiki: str) -> bool:
    """公式は留学生を名字だけで載せるので、氏名の一部と一致すれば同じ選手とみなす。"""
    parts = [normalize_name(p) for p in wiki.split("・")]
    return normalize_name(official) in parts or normalize_name(official) == normalize_name(wiki)


def compare(edition: int, section: int, official: list[dict], wiki: list[dict]) -> list[dict]:
    conflicts = []

    def add(university: str, field: str, off, wik, notes: str = "") -> None:
        conflicts.append({
            "edition": edition, "section": section, "university": university,
            "field": field, "official": off, "wikipedia": wik, "notes": notes,
        })

    by_name_wiki = {normalize_name(w["runner"]): w for w in wiki}
    used: set[int] = set()
    for o in official:
        w = by_name_wiki.get(normalize_name(o["runner"]))
        if w is None:
            candidates = [x for x in wiki if normalize_name(x["university"]) == normalize_name(o["university"])]
            if len(candidates) != 1:
                add(o["university"], "row", o["runner"], "", "Wikipedia に対応する行がない")
                continue
            w = candidates[0]
            if not same_runner(o["runner"], w["runner"]):
                add(o["university"], "runner", o["runner"], w["runner"])
        used.add(id(w))
        if normalize_name(o["university"]) != normalize_name(w["university"]):
            add(o["university"], "university", o["university"], w["university"], o["runner"])
        if o["section_time"] != w["section_time"]:
            add(o["university"], "section_time", o["section_time"], w["section_time"], o["runner"])
        if o["section_rank"] != w["section_rank"] and o["university"] != OPEN_TEAM:
            if not (o["section_rank"] is None and w["section_rank"] is None):
                add(o["university"], "section_rank", o["section_rank"], w["section_rank"], o["runner"])
    for w in wiki:
        if id(w) not in used:
            add(w["university"], "row", "", w["runner"], f"公式の表にない（Wikipedia の記録欄: {w['raw_time']}）")
    return conflicts


def parse_official_team(path: Path) -> dict[int, dict]:
    """大学別ページの 区間 → 選手・区間順位・区間タイム。"""
    for table in _soup(path).find_all("table"):
        head = [c.get_text(strip=True) for c in table.find_all("th")]
        if head[:4] != ["区間", "選手", "区間順位", "区間タイム"]:
            continue
        out = {}
        for tr in table.find_all("tr"):
            cells = tr.find_all(["th", "td"])
            values = [c.get_text(" ", strip=True) for c in cells]
            number = re.match(r"(\d+)", values[0]) if values else None
            if len(values) < 4 or not number:
                continue
            m = re.match(r"(\d)年\s*(.+)", values[1])
            link = cells[1].find("a")
            rid = re.search(r"rid=(\d+)", link["href"]) if link else None
            out[int(number.group(1))] = {
                "runner": " ".join((m.group(2) if m else values[1]).split()),
                "grade": int(m.group(1)) if m else None,
                "section_rank": int(values[2]) if values[2].isdigit() else None,
                "section_time": parse_time(values[3]),
                "runner_id": rid.group(1) if rid else None,
            }
        return out
    return {}


def apply_team_pages(edition: int, results: list[dict], conflicts: list[dict]) -> list[dict]:
    """大学別ページがある大学について、区間ページの欠落・重複を直し、裁定の材料を残す。"""
    ids = university_ids(edition)
    for university, uid in ids.items():
        path = raw_dir(edition) / f"team_{uid}.html"
        if not path.exists():
            continue
        team = parse_official_team(path)
        for section, t in team.items():
            rows = [r for r in results if r["university"] == university and r["section"] == section]
            match = [r for r in rows if normalize_name(r["runner"]) == normalize_name(t["runner"])]
            for r in rows:
                if r not in match:
                    results.remove(r)
                    conflicts.append({
                        "edition": edition, "section": section, "university": university,
                        "field": "row", "official": r["runner"], "wikipedia": "",
                        "notes": f"区間ページの行を除外。大学別ページの{section}区は{t['runner']}",
                    })
            if not match:
                results.append({
                    "edition": edition, "day": day_of(section), "section": section,
                    "university": university, **t, "finished": t["section_time"] is not None,
                    "notes": "区間ページに行がないため公式の大学別ページから補完",
                })
        for c in conflicts:
            if c["edition"] == edition and c["university"] == university and c["field"] in ("section_time", "section_rank"):
                value = team.get(c["section"], {}).get(c["field"])
                c["notes"] = f"{c['notes']}／公式の大学別ページ: {value}"
    order = list(ids)
    return sorted(results, key=lambda r: (r["section"], r["section_rank"] or 99, order.index(r["university"])))


def parse_day_totals(path: Path) -> dict[str, dict[str, float]]:
    """大会ページの 大学 → {往路, 復路} の合計タイム（公式）。"""
    totals = {}
    for tr in _soup(path).find("table").find_all("tr"):
        values = [c.get_text(" ", strip=True) for c in tr.find_all("td")]
        if len(values) == 5:
            totals[values[1]] = {"往路": parse_time(values[3]), "復路": parse_time(values[4])}
    return totals


def fix_by_total(university: str, rows: dict[int, dict], wiki: list[list[dict]], gap: float) -> list[tuple[int, dict]]:
    """1区間だけ Wikipedia の値に置き換えると合計が一致するなら、その区間と値を返す。"""
    candidates = []
    for section, row in rows.items():
        found = [w for w in wiki[section - 1] if normalize_name(w["university"]) == normalize_name(university)]
        if len(found) == 1 and found[0]["section_time"] is not None:
            if found[0]["section_time"] - row["section_time"] == gap:
                candidates.append((section, found[0]))
    return candidates if len(candidates) == 1 else []


def adopt(row: dict, w: dict) -> None:
    if not same_runner(row["runner"], w["runner"]):
        row.update(runner=w["runner"], grade=w["grade"], runner_id=None)
    row.update(section_time=w["section_time"], section_rank=w["section_rank"])
    row["notes"] = "公式の区間ページの値が公式の合計と合わないため、合計に一致する Wikipedia の値を採用"


def reconcile_totals(edition: int, results: list[dict], wiki: list[list[dict]], conflicts: list[dict]) -> None:
    """区間タイムの和を公式の往路・復路タイムと突き合わせる。

    公式の区間ページに行がない区間は、Wikipedia の値を足すと公式の合計に一致する場合に限り補う。
    """
    for university, days in parse_day_totals(raw_dir(edition) / "detail.html").items():
        for day, total in days.items():
            sections = range(1, 6) if day == "往路" else range(6, 11)
            rows = {r["section"]: r for r in results if r["university"] == university and r["day"] == day}
            known = sum(r["section_time"] or 0 for r in rows.values())
            missing = [s for s in sections if s not in rows]

            def record(section, notes: str) -> None:
                conflicts.append({
                    "edition": edition, "section": section, "university": university,
                    "field": "day_total", "official": total, "wikipedia": "", "notes": notes,
                })

            if total is None:
                record(day, "公式の合計タイムが読めない")
                continue
            if not missing:
                if known != total:
                    fixed = fix_by_total(university, rows, wiki, total - known)
                    for section, w in fixed:
                        record(section, f"公式の区間タイム {rows[section]['section_time']}（{rows[section]['runner']}）は公式の{day}合計 {total} と合わない。"
                                        f"合計に一致する Wikipedia の {w['section_time']}（{w['runner']}）を採用")
                        adopt(rows[section], w)
                    if not fixed:
                        record(day, f"区間タイムの和 {known} が公式の{day}タイムと一致しない（未解決）")
                continue
            fill = {}
            for s in missing:
                found = [w for w in wiki[s - 1] if normalize_name(w["university"]) == normalize_name(university)]
                if len(found) == 1 and found[0]["section_time"] is not None:
                    fill[s] = found[0]
            implied = total - known
            if len(fill) != len(missing) or sum(w["section_time"] for w in fill.values()) != implied:
                record(day, f"欠けている{missing}区を補えない（公式の合計との差 {implied}秒）")
                continue
            for s, w in fill.items():
                results.append({
                    "edition": edition, "day": day, "section": s, "university": university,
                    "runner": w["runner"], "grade": w["grade"], "section_time": w["section_time"],
                    "section_rank": w["section_rank"], "finished": True, "runner_id": None,
                    "notes": "公式の区間ページに行がない。選手名・学年・順位は Wikipedia、タイムは公式の合計との差で確認",
                })
    results.sort(key=lambda r: (r["section"], r["section_rank"] or 99))


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main() -> int:
    conflicts: list[dict] = []
    for edition in TRAIN_EDITIONS:
        wiki = parse_wikipedia_sections(raw_dir(edition) / "wikipedia.html")
        if len(wiki) != 10:
            print(f"第{edition}回: Wikipedia の区間成績の表が {len(wiki)} 個（10個のはず）")
            return 1
        results: list[dict] = []
        for section in range(1, 11):
            official = parse_official_section(raw_dir(edition) / f"section_{section:02d}.html", edition, section)
            results += official
            conflicts += compare(edition, section, official, wiki[section - 1])
        results = apply_team_pages(edition, results, conflicts)
        reconcile_totals(edition, results, wiki, conflicts)
        write_csv(interim_dir(edition) / "results.csv", RESULT_FIELDS, results)
        teams = len({r["university"] for r in results})
        print(f"第{edition}回: {len(results)} 行 / {teams} チーム × 10区 = {teams * 10}")
    write_csv(INTERIM / "conflicts.csv", CONFLICT_FIELDS, conflicts)
    print(f"食い違い: {len(conflicts)} 件")
    return 0


if __name__ == "__main__":
    sys.exit(main())
