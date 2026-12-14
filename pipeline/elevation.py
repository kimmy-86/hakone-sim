"""公式コースページの高低差図（data/raw/103/height/*.jpg）から標高の数列を読み取る。

図の赤い面の上端を1列ずつ拾う。横軸は面の左端=0km・右端=区間距離、
縦軸は面の下端=0m・いちばん上の目盛り線=図の最大目盛り。
出力: data/processed/elevation.json（図そのものは公開しない）
"""
from __future__ import annotations

import json
from collections import Counter

from PIL import Image

from .common import PROCESSED, RAW

STEP_KM = 0.1
# 区間: (区間距離km, 最上段の目盛りm, [(地点名, 図の▼の横位置px)])
CHARTS: dict[int, tuple[float, int, list[tuple[str, int]]]] = {
    1: (21.3, 80, [("新八ツ山橋", 522), ("六郷橋", 1037)]),
    2: (23.1, 80, [("生麦", 290), ("横浜駅前", 553), ("権太坂", 830), ("戸塚の壁", 1243)]),
    3: (21.4, 80, [("遊行寺坂", 391), ("藤沢橋", 465), ("浜須賀", 730), ("湘南大橋", 1034)]),
    4: (20.9, 80, [("押切坂", 591), ("酒匂橋", 899), ("登山鉄道ガード", 1087)]),
    5: (20.8, 1000, [("函嶺洞門", 417), ("大平台", 549), ("宮ノ下", 631), ("小涌園前", 731), ("最高地点", 899)]),
    6: (20.8, 1000, [("最高地点", 458), ("小涌谷踏切", 676), ("宮ノ下", 728), ("大平台", 808), ("箱根湯本", 961)]),
    7: (21.3, 80, [("登山鉄道ガード", 224), ("酒匂橋", 411), ("押切坂", 721)]),
    8: (21.4, 80, [("湘南大橋", 294), ("浜須賀", 612), ("藤沢跨線橋", 835), ("遊行寺坂", 938)]),
    9: (23.1, 80, [("権太坂", 583), ("横浜駅前", 865), ("生麦", 1128)]),
    10: (23.0, 80, [("六郷橋", 303), ("新八ツ山橋", 807)]),
}


def is_red(p: tuple[int, int, int]) -> bool:
    r, g, b = p
    return r > 150 and g < 130 and b < 130


def is_grid(p: tuple[int, int, int]) -> bool:
    return max(p) - min(p) < 14 and 170 < p[0] < 236


def read_chart(path, km: float, top_value: int, marks):
    image = Image.open(path).convert("RGB")
    width, height = image.size
    pixels = image.load()
    columns: dict[int, list[int]] = {}
    for x in range(width):
        red = [y for y in range(height) if is_red(pixels[x, y])]
        # 下の矢印は淡い色なので赤に数えない。ラベル付近のにじみは数点なので除く
        if len(red) >= 3:
            columns[x] = red
    base = Counter(max(ys) for ys in columns.values()).most_common(1)[0][0]
    area = sorted(x for x, ys in columns.items() if abs(max(ys) - base) <= 2)
    x0, x1 = area[0], area[-1]
    rows = [y for y in range(base - 5) if sum(is_grid(pixels[x, y]) for x in range(x0, x1)) > (x1 - x0) * 0.4]
    if not rows:
        raise ValueError(f"目盛り線が見つかりません: {path}")
    scale = top_value / (base + 1 - rows[0])

    def top_of(x: int) -> int | None:
        """いちばん上の赤。面の中の地点名ラベルで途切れるので、下からは辿らない"""
        ys = set(columns.get(x, []))
        return min((y for y in ys if y + 1 in ys and y + 2 in ys), default=None)

    tops = {x: top_of(x) for x in range(x0, x1 + 1)}
    count = round(km / STEP_KM)
    values = []
    for i in range(count + 1):
        centre = x0 + (x1 - x0) * i / count
        half = (x1 - x0) / count / 2
        near = [tops[x] for x in range(int(centre - half), int(centre + half) + 2) if tops.get(x) is not None]
        if not near:
            raise ValueError(f"標高が読めない位置があります: {path} {i * STEP_KM:.1f}km")
        values.append(round(max(0, (base + 1 - min(near)) * scale)))
    named = [[name, round((x - x0) / (x1 - x0) * km, 1)] for name, x in marks]
    return {"m": values, "marks": named}


def main() -> int:
    out = {}
    for section, (km, top, marks) in CHARTS.items():
        out[str(section)] = read_chart(RAW / "103" / "height" / f"{section:02d}.jpg", km, top, marks)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    (PROCESSED / "elevation.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for section, d in out.items():
        m = d["m"]
        print(f"{section}区: 始点{m[0]}m 終点{m[-1]}m 最高{max(m)}m 最低{min(m)}m")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
