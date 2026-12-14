"""区間タイムの予想モデルを学習・検証し、model.json と model-report.md を出力する。

    uv run python -m pipeline.model

    section_time = α[区間] + β[区間]·x + γ[回×往復] + u[大学] + ε

x は「最良の持ちタイム」をハーフ換算した秒数。γ は各往復で回を平均すると0になる形にし、
予測では0（平均的な年）とする。
"""

from __future__ import annotations

import json
import sys
import warnings
from datetime import date

import numpy as np
import pandas as pd
import statsmodels.api as sm

from pipeline.common import PROCESSED, ROOT, TRAIN_EDITIONS

SECTIONS = range(1, 11)
HALF_M = 21097.5
RIEGEL = 1.06
DISTANCE_M = {"pb_5000": 5000.0, "pb_10000": 10000.0, "pb_half": HALF_M}
EVENT_LABEL = {"pb_5000": "5000m", "pb_10000": "10000m", "pb_half": "ハーフ"}
# 数値を安定させるための中心（1:03:00）。出力する α は中心化を戻した値
X0 = 3780.0

MODEL_JSON = ROOT / "web" / "public" / "data" / "model.json"
REPORT = ROOT / "docs" / "model-report.md"


def half_factor(event: str) -> float:
    """その種目のタイムに掛けるとハーフ換算の秒になる係数（Riegel 式）。"""
    return (HALF_M / DISTANCE_M[event]) ** RIEGEL


def load(events: tuple[str, ...] = tuple(DISTANCE_M)) -> pd.DataFrame:
    df = pd.read_csv(PROCESSED / "dataset.csv")
    converted = pd.DataFrame({e: df[e] * half_factor(e) for e in DISTANCE_M})
    best = converted[list(events)].min(axis=1)
    # 指定の種目が1つも無い選手は、残りの種目で代用する
    best = best.fillna(converted.min(axis=1))
    df["x"] = best
    df["best_event"] = converted.idxmin(axis=1)  # 3種目の中で最良の種目（報告用）
    df = df[df["finished"] & df["x"].notna() & df["section_time"].notna()].copy()
    return df.reset_index(drop=True)


def design(df: pd.DataFrame, editions: list[int]) -> pd.DataFrame:
    cols: dict[str, np.ndarray] = {}
    for s in SECTIONS:
        here = (df["section"] == s).to_numpy(float)
        cols[f"a{s}"] = here
        cols[f"b{s}"] = here * (df["x"] - X0).to_numpy()
    # 回×往復の効果（和が0になるコーディング。最後の回を -1 とする）
    last = editions[-1]
    for day in ("往路", "復路"):
        on_day = (df["day"] == day).to_numpy(float)
        for ed in editions[:-1]:
            code = (df["edition"] == ed).to_numpy(float) - (df["edition"] == last).to_numpy(float)
            cols[f"g_{day}_{ed}"] = on_day * code
    return pd.DataFrame(cols, index=df.index)


def fit(df: pd.DataFrame, university: bool = True) -> dict:
    editions = sorted(df["edition"].unique().tolist())
    X = design(df, editions)
    y = df["section_time"]
    out: dict = {"editions": editions}
    if university:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            # lbfgs はこのデータで大学間の分散0・尤度 inf の壊れた解に落ちるため使わない
            result = sm.MixedLM(y, X, groups=df["university"]).fit(reml=True, method=["bfgs", "powell"])
        if not (result.converged and np.isfinite(result.llf) and result.cov_re.iloc[0, 0] > 0):
            raise RuntimeError("MixedLM が収束しない。大学効果をリッジ付き固定効果に切り替える必要がある")
        params = result.fe_params
        tau2 = float(result.cov_re.iloc[0, 0])
        sigma2 = float(result.scale)
        u = {name: float(v.iloc[0]) for name, v in result.random_effects.items()}
        n = df.groupby("university").size()
        # 大学補正の事後分散（固定効果の推定誤差は含まない近似）
        se = {name: (1 / (1 / tau2 + n[name] / sigma2)) ** 0.5 if tau2 > 0 else 0.0 for name in u}
        out.update(tau2=tau2, sigma2=sigma2, warnings=[str(w.message) for w in caught])
    else:
        params = sm.OLS(y, X).fit().params
        u, se = {}, {}
    out["params"] = params
    out["alpha"] = {s: float(params[f"a{s}"] - params[f"b{s}"] * X0) for s in SECTIONS}
    out["beta"] = {s: float(params[f"b{s}"]) for s in SECTIONS}
    out["u"], out["u_se"] = u, se
    fitted = X.to_numpy() @ params[X.columns].to_numpy() + df["university"].map(u).fillna(0).to_numpy()
    out["residuals"] = y.to_numpy() - fitted
    return out


def predict(model: dict, df: pd.DataFrame) -> np.ndarray:
    """標準タイム（平均的な年）。学習に無い大学は u = 0。"""
    alpha = df["section"].map(model["alpha"]).to_numpy()
    beta = df["section"].map(model["beta"]).to_numpy()
    return alpha + beta * df["x"].to_numpy() + df["university"].map(model["u"]).fillna(0).to_numpy()


def q10_by_section(model: dict, df: pd.DataFrame) -> dict[int, float]:
    return {s: float(np.quantile(model["residuals"][df["section"] == s], 0.10)) for s in SECTIONS}


def q10_pooled(model: dict, df: pd.DataFrame) -> dict[int, float]:
    """全区間の残差を区間の SD で標準化してプールし、区間の SD を掛けて戻す。"""
    res = pd.Series(model["residuals"], index=df.index)
    sd = res.groupby(df["section"]).std()
    z10 = float(np.quantile(res / df["section"].map(sd), 0.10))
    return {s: z10 * float(sd[s]) for s in SECTIONS}


def section_medians(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    return test["section"].map(train.groupby("section")["section_time"].median()).to_numpy()


def leave_one_edition_out(df: pd.DataFrame) -> pd.DataFrame:
    folds = []
    for held in TRAIN_EDITIONS:
        train, test = df[df["edition"] != held], df[df["edition"] == held].copy()
        full = fit(train)
        test["pred"] = predict(full, test)
        test["pred_nouniv"] = predict(fit(train, university=False), test)
        test["pred_median"] = section_medians(train, test)
        test["fast_section"] = test["pred"] + test["section"].map(q10_by_section(full, train))
        test["fast_pooled"] = test["pred"] + test["section"].map(q10_pooled(full, train))
        folds.append(test)
    return pd.concat(folds)


def metrics(cv: pd.DataFrame, column: str, level: bool = False) -> tuple[float, float]:
    """(MAE, R²)。level=True なら、その年の往復ごとのずれ（気象など）を取り除いて測る。"""
    error = cv["section_time"] - cv[column]
    if level:
        error = error - error.groupby([cv["edition"], cv["day"]]).transform("mean")
    spread = cv["section_time"] - cv.groupby("section")["section_time"].transform("mean")
    return float(error.abs().mean()), float(1 - (error**2).sum() / (spread**2).sum())


def table(header: list[str], rows: list[list]) -> str:
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(str(v) for v in row) + " |" for row in rows]
    return "\n".join(lines)


def build_report(df: pd.DataFrame, model: dict, cv: pd.DataFrame, q10: dict, sensitivity: list) -> str:
    by_section = []
    for s in SECTIONS:
        part = cv[cv["section"] == s]
        mae, r2 = metrics(part, "pred")
        mae_l, r2_l = level_metrics(cv, s)
        by_section.append([
            f"{s}区", len(part), f"{mae:.1f}", f"{r2:.2f}", f"{mae_l:.1f}", f"{r2_l:.2f}",
            f"{metrics(part, 'pred_median')[0]:.1f}", f"{metrics(part, 'pred_nouniv')[0]:.1f}",
            f"{model['beta'][s]:.2f}", f"{q10[s]:.0f}",
        ])

    baseline = []
    for label, column in (("本モデル", "pred"), ("大学補正なし", "pred_nouniv"), ("区間ごとの中央値", "pred_median")):
        mae, r2 = metrics(cv, column)
        mae_l, r2_l = metrics(cv, column, level=True)
        baseline.append([label, f"{mae:.1f}", f"{r2:.3f}", f"{mae_l:.1f}", f"{r2_l:.3f}"])

    coverage = []
    for held in TRAIN_EDITIONS:
        part = cv[cv["edition"] == held]
        bias = (part["section_time"] - part["pred"]).groupby(part["day"]).mean()
        coverage.append([
            f"第{held}回",
            f"{(part['section_time'] < part['fast_section']).mean():.1%}",
            f"{(part['section_time'] < part['fast_pooled']).mean():.1%}",
            f"{bias['往路']:+.0f}", f"{bias['復路']:+.0f}",
        ])
    in_sample = np.mean(model["residuals"] < df["section"].map(q10).to_numpy())
    coverage.append([
        "**全体**",
        f"**{(cv['section_time'] < cv['fast_section']).mean():.1%}**",
        f"{(cv['section_time'] < cv['fast_pooled']).mean():.1%}", "", "",
    ])

    ranked = sorted(model["u"].items(), key=lambda kv: kv[1])
    def u_rows(items):
        return [
            [name, f"{value:+.1f}", f"{value - 1.96 * model['u_se'][name]:+.1f} 〜 {value + 1.96 * model['u_se'][name]:+.1f}",
             int((df["university"] == name).sum())]
            for name, value in items
        ]

    events = df["best_event"].map(EVENT_LABEL).value_counts()
    three = df.dropna(subset=list(DISTANCE_M))
    gap5 = three["pb_5000"] * half_factor("pb_5000")
    other = np.minimum(three["pb_10000"] * half_factor("pb_10000"), three["pb_half"] * half_factor("pb_half"))
    share5 = float((gap5 < other).mean())
    delta5 = float((other - np.minimum(gap5, other)).mean())

    params = model["params"]
    year_rows = []
    for day in ("往路", "復路"):
        g = [float(params[f"g_{day}_{ed}"]) for ed in model["editions"][:-1]]
        year_rows.append([day] + [f"{v:+.0f}" for v in (*g, -sum(g))])
    negative = [s for s in SECTIONS if model["beta"][s] < 0]
    no_univ = fit(df, university=False)
    slope_note = "".join(
        f"\n- **{s}区の β が負**（{model['beta'][s]:.2f}）: 持ちタイムを速くすると予想がわずかに遅くなる。"
        f"大学補正なしでは {no_univ['beta'][s]:+.2f} で、持ちタイムと大学の強さが切り分けられていない"
        for s in negative
    )

    weak = [f"{row[0]}（R² {row[5]}）" for row in by_section if float(row[5]) < 0.2]

    return f"""# モデル検証結果

`uv run python -m pipeline.model` が生成する。最終生成: {date.today().isoformat()}

## データと方法

- 学習データ: 第{TRAIN_EDITIONS[0]}〜{TRAIN_EDITIONS[-1]}回の実走者 {len(df)} 件（大学 {df['university'].nunique()} 組。関東学生連合は1組）
- **持ちタイムの換算は Riegel 式（指数 {RIEGEL}）**。World Athletics Scoring Tables は入手できなかったため使っていない
- 最良の持ちタイムになった種目: {"、".join(f"{k} {v}件" for k, v in events.items())}
- モデル: statsmodels MixedLM（REML）。全体と leave-one-edition-out の全5回で収束した
- 大学間の SD {model['tau2'] ** 0.5:.1f} 秒、残差の SD {model['sigma2'] ** 0.5:.1f} 秒
- 区間距離: 第98〜102回と第103回の要項で同じ（コース変更による調整はしていない）

## 区間ごとの精度（leave-one-edition-out）

「そのまま」はアプリの予測と同じく平均的な年を仮定した誤差。「年の差を除く」は、抜いた回の往路・復路ごとの
全体的なずれ（気象など）を引いた誤差で、選手どうしの差をどれだけ当てられるかを表す。MAE は秒。

{table(["区間", "件数", "MAE", "R²", "MAE（年の差を除く）", "R²（年の差を除く）", "中央値のMAE", "大学補正なしのMAE", "β（持ちタイム1秒あたり）", "最速の差 q10（秒）"], by_section)}

## ベースライン比較（全区間）

{table(["方法", "MAE", "R²", "MAE（年の差を除く）", "R²（年の差を除く）"], baseline)}

R² は、区間ごとの平均との差を基準にした値。0 は「区間の平均を言うだけ」と同じ。

## 最速のカバー率

実際のタイムが「最速」より速かった割合（目標は約10%）。偏りは「実際 − 標準」の平均秒で、マイナスは高速な年。

{table(["抜いた回", "区間ごとの q10", "プールした q10", "往路の偏り", "復路の偏り"], coverage)}

- 学習データ内で区間ごとの q10 を使うと {in_sample:.1%}
- アプリでは**区間ごとの q10** を使う（各区間200件以上ある）

## 年の条件（γ。1区間あたりの秒）

予測では0（5回の平均的な年）とする。第102回は他の回より速く、この傾向が続くと実際のタイムは予想より速くなる。

{table(["", *[f"第{e}回" for e in model["editions"]]], year_rows)}

## 大学補正（秒。マイナスほど速い）

信頼区間は95%（固定効果の推定誤差を含まない近似）。

### 上位5校

{table(["大学", "補正", "95%区間", "件数"], u_rows(ranked[:5]))}

### 下位5校

{table(["大学", "補正", "95%区間", "件数"], u_rows(ranked[-5:][::-1]))}

## 持ちタイムの欠けの影響（第98・99回の5000m）

第98・99回のエントリーPDFは持ちタイム欄が1つで、5000mはほとんど載っていない。
第100〜102回で3種目そろう {len(three)} 件では、5000mが最良になる割合は {share5:.0%}、5000mを使うことで x は平均 {delta5:.1f} 秒速くなる。
種目の選び方を変えた leave-one-edition-out の比較:

{table(["x の作り方", "MAE", "MAE（年の差を除く）"], sensitivity)}

## 弱点

- 持ちタイムで説明しにくい区間（年の差を除いた R² が 0.2 未満）: {"、".join(weak) if weak else "なし"}
{slope_note.lstrip(chr(10))}
- 1区は集団走になりやすく、レース展開でタイムが大きく変わる
- 年の条件（気象）は予測できないため、実際のレースでは全体が一斉に数十秒ずれることがある
- 初出場などで第98〜102回に出場がない大学は補正が0
- 最速は「過去の上振れの上位10%」であり、選手個人の伸びや不調は反映しない
"""


def level_metrics(cv: pd.DataFrame, section: int) -> tuple[float, float]:
    """往復ごとの年のずれを全区間から推定して引き、1区間分の精度を返す。"""
    error = cv["section_time"] - cv["pred"]
    error = error - error.groupby([cv["edition"], cv["day"]]).transform("mean")
    mask = cv["section"] == section
    spread = cv.loc[mask, "section_time"] - cv.loc[mask, "section_time"].mean()
    return float(error[mask].abs().mean()), float(1 - (error[mask] ** 2).sum() / (spread**2).sum())


def main() -> int:
    df = load()
    model = fit(df)
    cv = leave_one_edition_out(df)
    q10 = q10_by_section(model, df)

    sensitivity = []
    for label, events in (
        ("3種目の最良（採用）", ("pb_5000", "pb_10000", "pb_half")),
        ("10000mとハーフの最良", ("pb_10000", "pb_half")),
        ("10000mのみ優先", ("pb_10000",)),
    ):
        other = leave_one_edition_out(load(events))
        sensitivity.append([label, f"{metrics(other, 'pred')[0]:.1f}", f"{metrics(other, 'pred', level=True)[0]:.1f}"])

    REPORT.write_text(build_report(df, model, cv, q10, sensitivity), encoding="utf-8", newline="\n")

    MODEL_JSON.parent.mkdir(parents=True, exist_ok=True)
    MODEL_JSON.write_text(json.dumps({
        "generated": date.today().isoformat(),
        "conversion": {
            "method": "riegel",
            "exponent": RIEGEL,
            # 秒に掛けるとハーフ換算の秒になる
            "toHalf": {"pb5000": half_factor("pb_5000"), "pb10000": half_factor("pb_10000"), "pbHalf": 1.0},
        },
        "sections": {
            str(s): {"alpha": round(model["alpha"][s], 3), "beta": round(model["beta"][s], 5), "q10": round(q10[s], 2)}
            for s in SECTIONS
        },
        "university": {name: round(v, 2) for name, v in sorted(model["u"].items())},
        # 学習データの x の範囲。外れた持ちタイムは外挿になる
        "xRange": [round(float(df["x"].min()), 1), round(float(df["x"].max()), 1)],
    }, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")

    print(REPORT.read_text(encoding="utf-8"))
    print("warnings:", model["warnings"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
