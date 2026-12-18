# mygarden

最終更新: 2026-12-19

いまの状態だけを書く。今日はじめて読む人が、すぐ分かる量に保つ。決めたことは [knowledge-base.md](knowledge-base.md) に、経緯は [HISTORY.md](HISTORY.md) に書き、ここからは番号で指す。

## 目的

Markdown のノートをリンクでつないで育てる、デジタルガーデンのアプリ。Mac と iPhone で書き、選んだノートだけを Web に公開する。

十分と言える線は、持ち主が、ふだんのノートをここで書き、公開もここから行うようになること（DEC-001）。

## いまの状態

<!-- 1 項目 1 行、10 行まで。形は「何ができた・何が残っている（DEC-001）」。変わったら行を書き直し、済んだら消す -->

- Mac の最初の版ができた。書く・つなぐ・写真を選んで公開する・右ペインの Claude とブラウザまで入っている（DEC-001〜042）
- 見た目を「Mac の標準」に直し（DEC-043）、キーだけで全部動かせるようにした（DEC-044〜053）
- 確かめたのは、窓を出さない道具（DEC-041）と試験まで。本物のキーの入力（日本語入力がオンのとき、Tab、右ペインに居るときのキー）は、持ち主が使う中で確かめる
- 公開先（Cloudflare Pages のガーデン専用のプロジェクト）は、まだ作っていない（DEC-013）
- iPhone 版は、まだ無い（DEC-004）

## まだ決めていないこと

- アプリのアイコン（5 つの案から持ち主が選ぶ。いまは案 1 が入っている。DEC-037）

## 構成

| 場所 | 役割 |
|---|---|
| [CLAUDE.md](CLAUDE.md) | AI の動き方の決まり |
| [knowledge-base.md](knowledge-base.md) | 決めたこと |
| [HISTORY.md](HISTORY.md) | 起きたことの記録 |
| [notes/](notes/README.md) | 検討中のメモ、調べた結果 |
| [docs/requirements.md](docs/requirements.md) | 要件のまとめ |
| [docs/research/](docs/research/README.md) | 外部の仕様や制約の調査 |
| [docs/design/icons/](docs/design/icons/README.md) | アイコンの案 |
| `web/` | 画面の中身（素の ES モジュール）。`web/vendor/` は、同梱している外の部品 |
| `mac/` | Mac の殻（Swift）。窓、保管庫の読み書き、右ペイン、公開 |
| `tools/`・`scripts/` | 開発用のサーバー、コマンドでの書き出し、アプリの組み立て |
| `sample-vault/` | 見本の保管庫（作り物） |
| `test/`・`mac/Tests/` | 試験 |

## 関連する場所

- リポジトリ: https://github.com/sunouchi/mygarden
- タスク: Linear（持ち主の手元にある。公開していない）
