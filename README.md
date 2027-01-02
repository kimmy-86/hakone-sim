# 箱根駅伝シミュレーター

第103回箱根駅伝（2027/1/2–3）のレース予想シミュレーター（非公式）。

仕様は [docs/spec.md](docs/spec.md)、予想モデルは [docs/model.md](docs/model.md)、データ出典は [docs/data-sources.md](docs/data-sources.md)。

## 予想の保存先

予想を保存して切り替えたり、仲間に見せたりするための保存先。無料の Google スプレッドシートを使う。

### 最初の設定

1. 新しいスプレッドシートを作り、「拡張機能 > Apps Script」を開く
2. `gas/Code.gs` の中身を貼り付けて保存する
3. 「デプロイ > 新しいデプロイ > ウェブアプリ」。実行するユーザーは「自分」、アクセスできるユーザーは「全員」
4. 表示された `/exec` で終わる URL を `web/src/config.ts` の `SHARED_URL` に入れて push する

### `gas/Code.gs` を直したとき

貼り直して保存し、「デプロイ > デプロイを管理 > 鉛筆の印 > バージョン: 新バージョン > デプロイ」。URL は変わらない
（「新しいデプロイ」を選ぶと URL が変わる）。

### 動き

- 何か変えると「予想 月/日 時:分」という名前で保存が始まる。以後は入力が3秒止まるごと（入力し続けても20秒ごと）と、画面を閉じるときに上書き保存する
- 画面上の帯の色が状態を表す。緑は編集中、黄は見るだけ、赤は保存できていないか、ほかで更新されている
- 帯の予想名を押すと一覧が開く。「複製」でいまの内容の写しを作り、「⋯」で名前の変更、開いた後の変更を別の予想に分ける、履歴、削除を選ぶ
- 他の人の予想は「編集する」を押すまで変更できない。別の端末が先に書き換えていたら上書きせずに知らせる
- 上書き前の内容は約10分ごとに「履歴」シートに残り、7日で消える。削除した予想も7日間は戻せる
- 合言葉はないので、サイトを開いた人は誰でも見たり編集したりできる。保存は300件まで

## セットアップ

```
uv sync
cd web && npm ci
```

## 開発

```
uv run python -m pytest pipeline/tests
cd web && npm run dev
cd web && npm test && npm run build
```

## データ取得

16名エントリーPDFを `data/raw/{回}/entry16.pdf` に置いてから実行する。

```
uv run python -m pipeline.fetch
uv run python -m pipeline.build_dataset
```

`build_dataset` は区間成績の読み取り、エントリーPDFの抽出、結合をまとめて行う。
初回は、食い違いのあった大学のページを取るために上の2つをもう一度実行する。

## モデルとフロント用データ

```
uv run python -m pipeline.elevation
uv run python -m pipeline.model
uv run python -m pipeline.export_web
```

## 公開と更新

`main` に push すると、GitHub Actions が GitHub Pages に公開する。
公開サイト: https://kimmy-86.github.io/hakone-sim/

画面が読むデータは `web/public/data/*.json`。元データ（`data/`）は git に入れないので、
書き出した JSON をコミットして公開する。

### 区間エントリー（12/29）

1. `data/interim/103/lineup.csv` を公式の区間エントリーで書き直す。列は `university,section,runner`
   （大学は正式名称、1大学につき10行。いまは予想が入っている）
2. `web/src/ui/input.ts` の「初期の区間配置は予想です。…」の文を「区間エントリー（12/29発表）を反映しています。」に直す
3. 書き出して確認し、push する

```
uv run python -m pipeline.export_web
cd web && npm test && npm run build && cd ..
git add web/public/data web/src/ui/input.ts
git commit -m "区間エントリーを反映"
git push
```

`16名エントリーにいない選手` と出たら、名前の字（髙/高、﨑/崎 など）を確かめる。

### 「区間エントリーを反映」ボタン

公式の区間エントリーPDFを `data/raw/103/section_entry.pdf` に置いて実行し、`web/public/data/official.json` をコミットする。

```
uv run python -m pipeline.official_lineup
```

ボタンを押すと予想を複製し、複製の方にこの名簿を反映する。元の予想と、新しく作る予想の初期配置（`lineup.json`）は変わらない。

### 「往路の結果を反映」ボタン

`data/raw/103/day1/` に速報の区間記録（`s020.json`〜`s060.json`）と関東学連の区間記録PDFを置いて実行し、`web/public/data/day1.json` をコミットする。

```
uv run python -m pipeline.day1_results
```

ボタンを押すと予想を複製し、複製の方の1〜5区を結果にする。確定した区間は変えられない。

### 当日変更（1/2 往路、1/3 復路）

発表は当日の朝。`web/public/data/official.json` の該当区間の選手IDを補員のIDに書き換えて push する（IDは `entries.json`）。画面ではもう一度ボタンを押す。
公開まで数分かかる。

### 更新が画面に出ないとき

その端末で一度でも入力していると、手元の内容が優先される。公開済みの予想も、作ったときの区間配置のまま残る。
予想名を押して出る一覧の「最初の配置から新しく作る」を押すと、新しい区間配置で始まる。

