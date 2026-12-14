# 箱根駅伝シミュレーター

第103回箱根駅伝（2027/1/2–3）のレース予想シミュレーター（非公式）。

仕様は [docs/spec.md](docs/spec.md)、予想モデルは [docs/model.md](docs/model.md)、データ出典は [docs/data-sources.md](docs/data-sources.md)。

## 「みんなの保存」の設定（任意）

名前を付けたシナリオを仲間と見られるようにするための保存先。無料の Google スプレッドシートを使う。

1. 新しいスプレッドシートを作り、「拡張機能 > Apps Script」を開く
2. `gas/Code.gs` の中身を貼り付け、`PASSPHRASE` を自分の合言葉に変える
3. 「デプロイ > 新しいデプロイ > ウェブアプリ」。実行するユーザーは「自分」、アクセスできるユーザーは「全員」
4. 表示された `/exec` で終わる URL を `web/src/config.ts` の `SHARED_URL` に入れて push する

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

区間エントリー・当日変更の取り込み手順は今後追記する。
