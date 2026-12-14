import csv

import pytest

from pipeline.common import TN, TRAIN_EDITIONS, interim_dir, normalize_name, parse_time, raw_dir
from pipeline.parse_results import parse_day_totals


def test_parse_time():
    assert parse_time("1時間0分40秒") == 3640
    assert parse_time("58分12秒") == 3492
    assert parse_time("1:00:40") == 3640
    assert parse_time("") is None


def test_normalize_name():
    assert normalize_name("伊豫田 達弥") == normalize_name("伊予田達弥")
    assert normalize_name("𠮷村　颯斗") == normalize_name("吉村 颯斗")
    assert normalize_name("ヴィンセント") == normalize_name("ビンセント")


needs_data = pytest.mark.skipif(not (interim_dir(102) / "results.csv").exists(), reason="抽出データがない")


def load(edition: int) -> list[dict]:
    with (interim_dir(edition) / "results.csv").open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


@needs_data
@pytest.mark.parametrize("edition", TRAIN_EDITIONS)
def test_every_team_has_ten_sections_matching_official_totals(edition):
    assert edition in TN
    rows = load(edition)
    totals = parse_day_totals(raw_dir(edition) / "detail.html")
    assert len(rows) == len(totals) * 10
    for university, days in totals.items():
        for day, total in days.items():
            times = [float(r["section_time"]) for r in rows if r["university"] == university and r["day"] == day]
            assert len(times) == 5, (university, day)
            assert sum(times) == total, (university, day)
