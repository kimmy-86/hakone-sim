# データ出典

## 公式（一次情報）

| 内容 | URL | 状態 |
|---|---|---|
| 公式サイト | https://www.hakone-ekiden.jp/ | 確認済み |
| 第103回 チームエントリー（16名） | https://www.hakone-ekiden.jp/_assets/2026/68fa4648555752ea477a8b3387d2a1dd30f01441.pdf | 確認済み |
| 第103回 競技実施要項 | https://www.hakone-ekiden.jp/_assets/2026/103hakone_competition%20implementation%20guidelines.pdf | 確認済み |
| 第98回 区間エントリー（持ちタイム付きの例） | https://www.hakone-ekiden.jp/_assets/2021/kukan.pdf | 確認済み |
| 過去の記録トップ | https://www.hakone-ekiden.jp/record/ | 確認済み |
| 大会（開催年）一覧 | https://www.hakone-ekiden.jp/record/tournaments.php | 確認済み |
| 出場選手リスト | https://www.hakone-ekiden.jp/record/tournament-runners.php | 確認済み |
| 区間別歴代ランキング | https://www.hakone-ekiden.jp/record/section-ranking.php | 確認済み |

`_assets/{前年}/` 配下に各回のPDFが置かれているとみられる（第98回 = `_assets/2021/`）。各回について以下を探す。

- 16名エントリー（12/10頃）
- 区間エントリー（12/29）
- 当日変更（1/2・1/3）
- 区間成績（区間タイム・区間順位）

## 区間成績の取得候補（第98〜102回）

大会別の総合結果ページには区間データがない（総合・往路・復路タイムのみ）。区間データは以下から探す。

| 回 | 総合結果ページ |
|---|---|
| 98 | https://www.hakone-ekiden.jp/record/tournament-detail.php?tn=101 |
| 99 | https://www.hakone-ekiden.jp/record/tournament-detail.php?tn=102 |
| 100 | https://www.hakone-ekiden.jp/record/tournament-detail.php?tn=103 |
| 101 | https://www.hakone-ekiden.jp/record/tournament-detail.php?tn=104 |
| 102 | https://www.hakone-ekiden.jp/record/tournament-detail.php?tn=106 |

- 大学別の大会詳細: `https://www.hakone-ekiden.jp/record/tournament-university.php?university_id={id}&tn={tn}`（tn は上表の値。区間データが載っているか要確認）
- 大会別・大学別の出場選手: https://www.hakone-ekiden.jp/record/tournament-runners.php
- 照合用: Wikipedia 各回ページの区間成績表

## 取得対象

| 回 | 年 | 用途 |
|---|---|---|
| 98〜102 | 2022〜2026 | 学習データ |
| 103 | 2027 | 予想対象（16名エントリー・区間エントリー・当日変更） |

エントリー関連PDFはユーザーが用意済み（`data/raw/` に配置）。
| 全回 | — | 選手の過去出走記録の表示（第103回エントリー選手の分のみ） |

## 照合用（二次情報）

- Wikipedia 各回のページ（区間成績表）
- 関東学連 https://www.kgrr.org/

## 取得状況

最終更新: 2026-12-14

| 回 | 16名エントリー | 区間エントリー | 当日変更 | 区間成績（公式） | Wikipedia | 要項・コース |
|---|---|---|---|---|---|---|
| 98 | 取得済み | 不要 | 不要 | 取得済み（210行） | 照合済み | — |
| 99 | 取得済み | 不要 | 不要 | 取得済み（210行） | 照合済み | — |
| 100 | 取得済み | 不要 | 不要 | 取得済み（230行） | 照合済み | — |
| 101 | 取得済み | 不要 | 不要 | 取得済み（210行） | 照合済み | — |
| 102 | 取得済み | 不要 | 不要 | 取得済み（210行） | 照合済み | — |
| 103 | 取得済み | 12/29 発表予定 | 1/2・1/3 発表予定 | — | — | 取得済み |

98〜102回の区間エントリー・当日変更は使わない（実走者は区間成績、持ちタイムは16名エントリーから取る）。

**ダウンロード依頼中**: World Athletics Scoring Tables of Athletics（屋外・最新版）。
https://worldathletics.org/about-iaaf/documents/technical-information から取得し、`data/raw/wa_scoring_tables.pdf` に保存する。
公式サイトは転送がループするため自動取得できなかった。ない場合は Riegel 式で代用する。

### 16名エントリーの元ファイル名

| 回 | 元ファイル名 | 保存先 |
|---|---|---|
| 98 | team_ichiran.pdf | data/raw/098/entry16.pdf |
| 99 | 7ebb2ba6df2a58d2381f18ad82c992a8c56ca808.pdf | data/raw/099/entry16.pdf |
| 100 | f1369b4673eca71355f1c8a07a327b8e19cd56d0.pdf | data/raw/100/entry16.pdf |
| 101 | 9e87a0711ff5b66fe2b43d8044b529869dce0c81.pdf | data/raw/101/entry16.pdf |
| 102 | 5b0fad63e259a678d2b6ee1c282cb4d3f550b08e.pdf | data/raw/102/entry16.pdf |
| 103 | 68fa4648555752ea477a8b3387d2a1dd30f01441.pdf | data/raw/103/entry16.pdf |

### 使った公式ページ

- 区間成績: `record/tournament-section.php?tn={101,102,103,104,106}&section=1..10`
- 往路・復路の合計（検算用）: `record/tournament-detail.php?tn=…`
- 食い違いのあった大学: `record/tournament-university.php?university_id=…&tn=…`
- 103回: 開催要項 `_assets/2026/103hakone_yoko1109.pdf`（区間距離・参加校・メンバー変更）、競技実施要項（繰り上げ）、`course/`

### 食い違いと裁定

全件は `data/interim/conflicts.csv`（git管理外）。

公式の区間ページに行がなく、公式の往路・復路合計との差が Wikipedia の値と秒まで一致したため補った（選手名・学年・区間順位は Wikipedia）:

- 98回 國學院大學 1区・5区
- 101回 山梨学院大学 4区、創価大学 8区、関東学生連合 8区
- 102回 関東学生連合 7区

公式の区間ページの値が公式の合計と合わず、Wikipedia の値なら一致するため、Wikipedia の値を採用した:

| 回・区 | 大学 | 公式の区間ページ | 採用した値 |
|---|---|---|---|
| 100回4区 | 山梨学院大学 | 1:04:57（和田瑛登） | 1:03:07（和田瑛登） |
| 101回5区 | 法政大学 | 1:12:19（野田晶斗） | 1:12:43（野田晶斗） |
| 101回9区 | 立教大学 | 1:09:44（国安広人） | 1:10:06（安藤圭佑） |

そのほか、区間順位の1違いと選手名の表記差は公式を採用した。

## コースの標高（2026-12-14 追加）

- 公式コースページ https://www.hakone-ekiden.jp/course/ の区間ごとの高低差図（`data/raw/103/height/`、git管理外）
- `uv run python -m pipeline.elevation` が図の輪郭を読み取る。図そのものは公開しない。最高地点の読み取りは約870m（公式の記載は約874m）

## 区間配置の予想（案。2026-12-14 時点、未適用）

優先順は「第102回と同じ区間」→ 1 → 2 → 持ちタイム順。結果は `data/interim/103/lineup_proposal.csv`（git管理外）。

1. 滝山慎治ブログ「当初予想」(2026-12-12、エントリー発表後) https://takiyamashinji.com/number103-hakone-ekiden-2027-expectation/
   - 関東学生連合のみ https://hakonankit-fd.com/article/post-27951.html (2026-12-11)
2. 箱根駅伝にかける (2026-11-04、エントリー発表前) https://hakonankit-fd.com/article/post-27698.html

いずれも個人の予想で、公式情報ではない。
