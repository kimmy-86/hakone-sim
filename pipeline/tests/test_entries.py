"""抽出値を、PDFのページを画像で目視して読み取った値と照合する。"""

import pytest

from pipeline.common import PROCESSED, TRAIN_EDITIONS, raw_dir, read_csv
from pipeline.parse_entries import parse_edition, parse_pb

needs_pdf = pytest.mark.skipif(not (raw_dir(103) / "entry16.pdf").exists(), reason="原本PDFがない")
needs_dataset = pytest.mark.skipif(not (PROCESSED / "dataset.csv").exists(), reason="結合データがない")


def test_parse_pb():
    assert parse_pb("29 : 30 . 36") == (1770.36, "")
    assert parse_pb("1 : 04 : 20") == (3860, "")
    assert parse_pb(": 59 : 30") == (3570, "")
    assert parse_pb(": .") == (None, "")
    assert parse_pb("") == (None, "")


def t(minutes: int, seconds: float) -> float:
    return round(minutes * 60 + seconds, 2)


# 回, 大学, 選手, 5000m, 10000m, ハーフ
CHECKED = [
    (98, "駒澤大学", "田澤 廉", None, t(27, 23.44), None),
    (98, "駒澤大学", "大坪 幸太", t(14, 10.05), None, t(65, 56)),
    (99, "駒澤大学", "円 健介", None, t(28, 29.11), t(61, 51)),
    (99, "駒澤大学", "佐藤 圭汰", t(13, 22.91), None, None),
    (100, "順天堂大学", "三浦 龍司", t(13, 26.78), t(28, 32.28), t(61, 41)),
    (100, "順天堂大学", "吉岡 大翔", t(13, 22.99), t(28, 46.96), None),
    (101, "関東学生連合", "片川 祐大", t(13, 41.72), t(28, 11.20), t(62, 6)),
    (101, "関東学生連合", "古川 大晃", t(14, 3.20), t(29, 8.79), t(64, 10)),
    (102, "駒澤大学", "佐藤 圭汰", t(13, 9.45), t(27, 28.50), None),
    (102, "駒澤大学", "森重 清龍", t(14, 5.31), None, t(62, 51)),
    (103, "青山学院大学", "鳥井 健太", t(13, 36.73), t(28, 10.02), t(62, 23)),
    (103, "青山学院大学", "石川 浩輝", t(13, 47.76), None, t(62, 15)),
]


@needs_pdf
@pytest.mark.parametrize("edition", sorted({c[0] for c in CHECKED}))
def test_entries_match_values_read_from_the_page(edition):
    rows = parse_edition(edition)
    by_key = {(r["university"], r["runner"]): r for r in rows}
    for _, university, runner, pb5, pb10, half in (c for c in CHECKED if c[0] == edition):
        row = by_key[(university, runner)]
        assert (row["pb_5000"], row["pb_10000"], row["pb_half"]) == (pb5, pb10, half), runner
    teams = {r["university"] for r in rows}
    assert len(rows) == len(teams) * 16


@needs_dataset
def test_dataset_counts_and_known_results():
    rows = read_csv(PROCESSED / "dataset.csv")
    for edition, expected in zip(TRAIN_EDITIONS, (210, 210, 230, 210, 210)):
        assert sum(r["edition"] == str(edition) for r in rows) == expected
    assert not read_csv(PROCESSED / "unmatched.csv")

    def time_of(edition, section, university):
        (row,) = [
            r for r in rows
            if (r["edition"], r["section"], r["university"]) == (str(edition), str(section), university)
        ]
        return float(row["section_time"])

    assert time_of(98, 1, "中央大学") == 3640  # 吉居大和 1:00:40
    assert time_of(99, 1, "明治大学") == 3764  # 富田峻平 1:02:44
    assert time_of(100, 2, "青山学院大学") == 3967  # 黒田朝日 1:06:07
    assert time_of(101, 9, "立教大学") == 4206
