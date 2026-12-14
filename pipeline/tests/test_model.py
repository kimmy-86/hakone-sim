import json

import numpy as np
import pytest

from pipeline.common import PROCESSED
from pipeline.export_web import OUT, person_key
from pipeline.model import MODEL_JSON, fit, half_factor, load, predict


def test_half_conversion():
    assert half_factor("pb_half") == 1.0
    # 10000m 28:00 はハーフ換算で 1:01〜1:02 台
    assert 3660 < 1680 * half_factor("pb_10000") < 3780


def test_person_key_ignores_name_order():
    assert person_key("キムタイ ヴィクター") == person_key("ヴィクター・キムタイ")
    assert person_key("佐藤 圭汰") != person_key("佐藤 一世")


@pytest.mark.skipif(not ((PROCESSED / "dataset.csv").exists() and MODEL_JSON.exists()), reason="データがない")
def test_model_json_reproduces_python_predictions():
    """フロントと同じ式（α + β·x + u）が、学習側の予測と一致する。"""
    df = load()
    model = fit(df)
    exported = json.loads(MODEL_JSON.read_text(encoding="utf-8"))
    front = [
        exported["sections"][str(s)]["alpha"] + exported["sections"][str(s)]["beta"] * x
        + exported["university"].get(u, 0)
        for s, x, u in zip(df["section"], df["x"], df["university"])
    ]
    assert np.abs(np.array(front) - predict(model, df)).max() < 0.1
    assert all(v["q10"] < 0 for v in exported["sections"].values())


@pytest.mark.skipif(not (OUT / "entries.json").exists(), reason="出力がない")
def test_exported_entries_have_no_personal_details():
    entries = json.loads((OUT / "entries.json").read_text(encoding="utf-8"))
    players = [p for team in entries.values() for p in team]
    assert len(entries) == 21 and len(players) == 336
    allowed = {"id", "name", "kana", "grade", "pb5000", "pb10000", "pbHalf", "captain", "school"}
    assert set().union(*players) <= allowed
