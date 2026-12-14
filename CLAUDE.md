# 箱根駅伝シミュレーター

第103回箱根駅伝（2027/1/2–3）のレース予想シミュレーター。スマホ特化の静的サイトとして GitHub Pages で公開する。

- 機能仕様: `docs/spec.md`
- 予想モデル: `docs/model.md`
- データ出典: `docs/data-sources.md`

## ディレクトリ

```
hakone-sim/
├── CLAUDE.md
├── README.md
├── docs/
│   ├── spec.md              # 機能・画面仕様
│   ├── model.md             # 予想モデル仕様
│   ├── model-report.md      # モデル検証結果（Claudeが生成）
│   └── data-sources.md      # 出典URL・取得状況
├── data/
│   ├── raw/                 # 公式PDF等の原本（git管理外）
│   │   └── {回}/            # 例: 098/ … 103/
│   ├── interim/             # PDFから抽出したCSV（回ごと）
│   │   └── conflicts.csv    # 出典間の食い違い記録
│   └── processed/           # モデル学習用の結合済みデータ
├── pipeline/                # Python（データ取得・整形・モデル）
│   ├── fetch.py
│   ├── parse_entries.py     # 16名エントリー・区間エントリー・当日変更
│   ├── parse_results.py     # 区間タイム
│   ├── build_dataset.py     # 実走者 × エントリー時持ちタイム × 区間タイム
│   ├── model.py             # 学習・検証・model.json 出力
│   ├── export_web.py        # web/public/data/*.json 出力
│   └── tests/
├── web/                     # フロント（Vite + TypeScript）
│   ├── index.html
│   ├── src/
│   └── public/data/         # teams / entries / history / model / course の JSON
└── .github/workflows/deploy.yml
```

## 技術スタック

- データ処理: Python 3.12 / uv / pdfplumber / pandas / statsmodels
- フロント: Vite + TypeScript（UIフレームワークは使わない、または Preact まで）。出力は静的ファイルのみ
- デプロイ: GitHub Actions → GitHub Pages

## コマンド

```
uv run python -m pipeline.fetch          # 原本取得
uv run python -m pipeline.build_dataset  # 抽出・結合
uv run python -m pipeline.model          # 学習・検証
uv run python -m pipeline.export_web     # フロント用JSON出力
uv run pytest pipeline/tests
cd web && npm run dev / npm run build
```

## ルール

- 学習データは第98回（2022年）〜第102回（2026年）のみ。それ以前は使わない
- エントリー関連PDF（16名エントリー・区間エントリー・当日変更）はユーザーが用意して `data/raw/` に置く。区間成績は web から取得する
- 一次情報は hakone-ekiden.jp と関東学連の公式PDF。Wikipedia・ブログ等は照合用。食い違いは `data/interim/conflicts.csv` に記録し、公式を採用する
- 持ちタイムは「その回のエントリーPDFに載っている値（エントリー時点）」を使う。後から更新された自己ベストで上書きしない
- 区間エントリーと実走者は当日変更で異なる。学習データは必ず実走者で作る
- 推測で値を埋めない。不明値は null にし、理由を notes 列に書く
- 選手名の照合は全角/半角スペース・異体字（髙/高、﨑/崎 等）を正規化してから行う。同姓同名は学年・出身校で区別する
- 原本は `data/raw/` に保存し、git管理外にする。連続ダウンロードは1秒以上間隔を空ける
- 取得できない資料は、URLと保存先パスを示してユーザーにダウンロードを依頼する
- 日本テレビのロゴ・番組名・スポンサー表記・放送素材は使わない。UIは中継風のオリジナルデザインにする
- 大学のロゴ・校章は使わない。チームカラーの色帯と略称テキストのみ
- 幅375pxのスマホを基準に設計する。PCは中央寄せの拡大表示でよい
- タイムは内部では秒（number）で持ち、表示時に h:mm:ss / m:ss に整形する
- 各フェーズの完了時に作業を止め、結果を報告して確認を取ってから次へ進む
