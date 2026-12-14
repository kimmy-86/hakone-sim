# 箱根駅伝シミュレーター

第103回箱根駅伝（2027/1/2–3）のレース予想シミュレーター（非公式）。

仕様は [docs/spec.md](docs/spec.md)、予想モデルは [docs/model.md](docs/model.md)、データ出典は [docs/data-sources.md](docs/data-sources.md)。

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

データ取得・モデルのコマンドと、区間エントリー・当日変更の取り込み手順は各フェーズで追記する。
