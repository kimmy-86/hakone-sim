"""実走者（区間成績）に、エントリー時点の持ちタイムを結びつける。

    uv run python -m pipeline.build_dataset

出力:
    data/processed/dataset.csv    学習データ（1行 = 1区間の実走者）
    data/processed/unmatched.csv  エントリーと照合できなかった実走者
"""

from __future__ import annotations

import re
import sys

from pipeline import parse_entries, parse_results
from pipeline.common import PROCESSED, TRAIN_EDITIONS, interim_dir, normalize_name, read_csv, write_csv

DATASET_FIELDS = [
    "edition", "day", "section", "university", "school", "runner", "grade",
    "pb_5000", "pb_10000", "pb_half", "section_time", "section_rank", "finished", "notes",
]
UNMATCHED_FIELDS = ["edition", "section", "university", "runner", "grade", "notes"]


def name_parts(name: str) -> set[str]:
    """照合に使う形。全体と、空白や「・」で区切られた各部分（留学生は名字だけで載ることがある）。"""
    return {normalize_name(name)} | {normalize_name(p) for p in re.split(r"[\s　・]+", name) if p}


def find_entry(result: dict, team: list[dict]) -> tuple[dict | None, str]:
    """同じ回・同じ大学の16名から実走者を探す。(エントリー, 照合の補足) を返す。"""
    target = normalize_name(result["runner"])
    exact = [e for e in team if normalize_name(e["runner"]) == target]
    partial = exact or [e for e in team if target in name_parts(e["runner"])]
    if not partial:
        # 「リチャードエティーリ」のように空白なしの氏名。学年も一致する場合に限る
        partial = [
            e for e in team
            if normalize_name(e["runner"]).endswith(target) and e["grade"] == result["grade"]
        ]
    if len(partial) > 1 and result["grade"]:
        partial = [e for e in partial if e["grade"] == result["grade"]]
    if len(partial) != 1:
        return None, "該当なし" if not partial else "候補が複数"
    entry = partial[0]
    note = "" if exact else f"名字で照合（エントリー: {entry['runner']}）"
    if result["grade"] and entry["grade"] and result["grade"] != entry["grade"]:
        note = f"学年がエントリー({entry['grade']})と区間成績({result['grade']})で違う"
    return entry, note


def build() -> tuple[list[dict], list[dict]]:
    dataset, unmatched = [], []
    for edition in TRAIN_EDITIONS:
        entries: dict[str, list[dict]] = {}
        for e in read_csv(interim_dir(edition) / "entries.csv"):
            entries.setdefault(normalize_name(e["university"]), []).append(e)

        for r in read_csv(interim_dir(edition) / "results.csv"):
            entry, note = find_entry(r, entries.get(normalize_name(r["university"]), []))
            notes = [n for n in (r["notes"], note) if n]
            if entry is None:
                unmatched.append({
                    "edition": edition, "section": r["section"], "university": r["university"],
                    "runner": r["runner"], "grade": r["grade"], "notes": note,
                })
                notes = [r["notes"], f"エントリーと照合できない（{note}）"] if r["notes"] else [f"エントリーと照合できない（{note}）"]
            else:
                notes += [n for n in [entry["notes"]] if n]
            dataset.append({
                "edition": edition,
                "day": r["day"],
                "section": r["section"],
                "university": r["university"],
                "school": entry["school"] if entry else "",
                "runner": entry["runner"] if entry else r["runner"],
                "grade": (entry or r)["grade"] or r["grade"],
                "pb_5000": entry["pb_5000"] if entry else "",
                "pb_10000": entry["pb_10000"] if entry else "",
                "pb_half": entry["pb_half"] if entry else "",
                "section_time": r["section_time"],
                "section_rank": r["section_rank"],
                "finished": r["finished"],
                "notes": "、".join(notes),
            })
    return dataset, unmatched


def main() -> int:
    parse_results.main()
    parse_entries.main()
    dataset, unmatched = build()
    write_csv(PROCESSED / "dataset.csv", DATASET_FIELDS, dataset)
    write_csv(PROCESSED / "unmatched.csv", UNMATCHED_FIELDS, unmatched)

    print("\n回  行数 チーム 未照合 5000m欠損 10000m欠損 ハーフ欠損 3種目とも欠損")
    for edition in TRAIN_EDITIONS:
        rows = [r for r in dataset if r["edition"] == edition]
        def rate(key: str) -> str:
            return f"{sum(not r[key] for r in rows) / len(rows):6.1%}"
        none = sum(not (r["pb_5000"] or r["pb_10000"] or r["pb_half"]) for r in rows)
        print(
            f"{edition:<3} {len(rows):4} {len({r['university'] for r in rows}):4} "
            f"{sum(u['edition'] == edition for u in unmatched):5}   "
            f"{rate('pb_5000')}    {rate('pb_10000')}    {rate('pb_half')}   {none}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
