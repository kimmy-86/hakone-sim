# 箱根駅伝シミュレーター

第103回箱根駅伝（2027/1/2–3）のレース予想シミュレーター（非公式）。

仕様は [docs/spec.md](docs/spec.md)、予想モデルは [docs/model.md](docs/model.md)、データ出典は [docs/data-sources.md](docs/data-sources.md)。

## 「みんなの保存」の設定（任意）

名前を付けたシナリオを仲間と見られるようにするための保存先。無料の Google スプレッドシートを使う。

1. 新しいスプレッドシートを作り、「拡張機能 > Apps Script」を開く
2. `gas/Code.gs` の中身を貼り付けて保存する
3. 「デプロイ > 新しいデプロイ > ウェブアプリ」。実行するユーザーは「自分」、アクセスできるユーザーは「全員」
4. 表示された `/exec` で終わる URL を `web/src/config.ts` の `SHARED_URL` に入れて push する

合言葉はないので、サイトを開いた人は誰でも一覧を見て追加できる。保存は300件までで、超えると古いものから消える。
消したいシナリオはスプレッドシートの行を削除する。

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

### 当日変更（1/2 往路、1/3 復路）

発表は当日の朝。変更のあった区間の `runner` を書き換え（補員の名前にする）、上と同じコマンドで push する。
公開まで数分かかる。

### 更新が画面に出ないとき

その端末で一度でも入力していると、保存した内容が優先される。
「結果・共有」の「最初の配置に戻す」を押すと新しい区間配置になる（自分の入力は消える）。

