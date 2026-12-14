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

（Claude Code が回ごとに更新する: 取得済み / ユーザーにダウンロード依頼中 / 見つからない）
