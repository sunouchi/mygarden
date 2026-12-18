# 技術調査: CodeMirror 6 のライブプレビュー / Claude Code の子プロセス呼び出し / Claude デスクトップのショートカット

調査日: 2026-12-19。「事実」は公式資料・npm の登録情報・CDN の実物・公開リポジトリの実物で確かめたもの。「推奨・解釈」と書いたものは調査者の判断で、事実ではない。

---

## A. CodeMirror 6 でライブプレビュー（カーソルのある所だけ Markdown 記号を見せる）

### A1. パッケージと最新版（npm の `registry.npmjs.org/<名前>/latest` で確認、全て MIT）

| パッケージ | 最新版 |
| -- | -- |
| codemirror（basicSetup 一式） | 6.0.2 |
| @codemirror/state | 6.7.6 |
| @codemirror/view | 6.44.3 |
| @codemirror/language | 6.13.1 |
| @codemirror/commands | 6.11.2 |
| @codemirror/autocomplete | 6.20.4 |
| @codemirror/lang-markdown | 6.5.3 |
| @codemirror/search | 6.7.3 |
| @codemirror/language-data | 6.5.2（コードブロックの言語パーサ集。重い） |
| @lezer/markdown | 1.8.3 |
| @lezer/common | 1.5.7 |
| @lezer/highlight | 1.2.5 |

- `@codemirror/lang-markdown` は `@codemirror/lang-html`（→ lang-css・lang-javascript・@lezer/html・css・javascript）を依存に持つ。
- 各パッケージの package.json の `exports.import` は `./dist/index.js`（素の ES モジュール）。

出典: https://registry.npmjs.org/@codemirror/view/latest ほか各パッケージ

### A2. 「カーソルのある所だけ記号を見せる」定番の作り方

事実（公式 https://codemirror.net/examples/decoration/ と https://codemirror.net/docs/ref/ ）:
- 装飾（Decoration）は 4 種: mark（属性・ラップ要素を付ける）、widget（DOM を差し込む）、replace（範囲を隠す。widget で置き換えも可）、line（行の要素に属性を付ける。行頭位置で作る）。
- 装飾の出し方は 2 通り: 直接（StateField から `EditorView.decorations.from(field)`）と、関数経由（ViewPlugin の `decorations: v => v.decorations`）。公式は「縦方向のレイアウトを大きく変える装飾（ブロック widget、改行を含む replace）は直接提供でなければならない。関数経由はビューポート計算後に呼ばれるため」と書いている。
- ViewPlugin で syntaxTree を読む公式の例: `update()` の中で `update.docChanged || update.viewportChanged || syntaxTree(update.startState) != syntaxTree(update.state)` のとき `syntaxTree(view.state).iterate({from, to, enter})`（`view.visibleRanges` の範囲だけ）で作り直す。
- `Decoration.replace({})` は範囲を隠す。ブロックレベルは `block: true`。`inclusive` の既定はインラインで false。
- `EditorView.atomicRanges` に同じ範囲集合を渡すと、カーソル移動・Backspace が隠した範囲を 1 つの塊として扱う（公式例は `[[name]]` を widget に置き換える `MatchDecorator` ＋ `atomicRanges`）。
- 選択範囲との重なり判定は `view.state.selection.ranges`（`r.from`/`r.to`）と node の `from`/`to` の比較で書く（公式例にこの判定そのものは無い。下の実装例の実物で確認）。
- @lezer/markdown 1.8.3 のソースに出てくるノード名: ATXHeading1〜6、SetextHeading1/2、HeaderMark、ListMark、Task、TaskMarker、BulletList、OrderedList、ListItem、Blockquote、QuoteMark、HorizontalRule、FencedCode、CodeMark、CodeInfo、CodeText、InlineCode、Emphasis、StrongEmphasis、EmphasisMark、Strikethrough、StrikethroughMark、Link、Image、LinkMark、LinkLabel、LinkTitle、URL、Autolink、Table、TableDelimiter、Emoji、Subscript、Superscript。（Strikethrough・Table・Task は GFM 拡張。`markdownLanguage` が GFM 込み、`commonmarkLanguage` は厳格 CommonMark）
- `[[ノート名]]` は @lezer/markdown に標準のノードが無い。公式例の `MatchDecorator`（正規表現で装飾）か、自前の Lezer 拡張（`MarkdownConfig` を `markdown({extensions})` に渡す）で作ることになる。

推奨・解釈: 行単位（カーソル行だけ記号を出す）なら、StateField で「行ごとの Decoration.line ＋ 記号の Decoration.replace」を作り、選択のある行は記号の replace を出さない、という形が最も単純。Tab 揃えや見出しの文字サイズなど縦に影響するものは StateField 側に置く（公式の制約のため）。

### A3. 公開されている実装例（GitHub API とソースで確認）

| 名前 | URL | ライセンス | 状態 |
| -- | -- | -- | -- |
| codemirror-rich-markdoc | https://github.com/segphault/codemirror-rich-markdoc | MIT | 最終 push 2024-11-20。README に「カーソルのある要素の記号だけ表示」。既知の問題に画像構文の未対応・`[foo]` が誤ってリンク扱いなど。`src/richEdit.ts` は selectionSet でも ViewPlugin を作り直す。`composing` の判定は見つからなかった |
| ink-mde | https://github.com/davidmyersdev/ink-mde | MIT | 最終 push 2026-07-31、v0.34.0。README に「Hybrid plain-text Markdown rendering」「Inline Markdown image previews」 |
| SilverBullet | https://github.com/silverbulletmd/silverbullet | MIT | 最終 push 2026-12-18。`client/codemirror/syntax/hide_mark.ts` が StateField で、カーソルが Emphasis などの要素の範囲内に無いときだけ記号を非表示にする（要素単位）。この実装は codeberg.org/retronav/ixora（Apache-2.0）からの fork と冒頭に明記。`client/codemirror/editing/` に markdown_enter.ts・list_indent.ts・pointer_preview.ts など |
| Zettlr | https://github.com/Zettlr/Zettlr | GPL-3.0 | 最終 push 2026-12-15。`source/common/modules/markdown-editor/renderers/` に render-emphasis など。GPL なのでコードの流用は不可（MIT のリポジトリに入れられない） |
| HyperMD | https://github.com/laobubu/HyperMD | MIT | 最終 push 2021-01-05。CodeMirror 5 向けで更新停止（rich-markdoc の README にもそう書いてある） |

確かめられなかった点: 各実装が日本語入力中に壊れないかは動かして確かめていない。ink-mde の内部実装（どのファイルがライブプレビューか）は読んでいない。

### A4. 日本語入力（変換中）と decoration の既知問題

事実（discuss.codemirror.net の実物）:
- 「decoration の replace と IME が絡む不具合」の報告は複数ある。
  - 2023-03 https://discuss.codemirror.net/t/composition-issues-in-firefox-on-mac-with-widgets/5988 （Firefox/Mac、日本語ローマ字入力で widget 近くの変換が乱れる）。作者が 2023-03-20 に修正（widget の buffer node 後に変換が途切れる件）
  - 2023-06 https://discuss.codemirror.net/t/maybe-bug-with-decoration-and-ime-input/6745 （Chrome/macOS、拼音。変換中に linter と Decoration.replace があると変換終了時に widget が消える）
  - 2026-06 https://discuss.codemirror.net/t/bug-ime-selection-is-not-updated-when-decoration-mark-contains-multiple-decoration-replace-decorations/9785 （Safari 26.5/macOS。1 つの mark の中に replace が 2 つあると選択が更新されない）。作者の回答: 原因は Safari が「変換の前にあるノードが変わる」と変換選択の挙動を変えること。widget の再利用を丁寧にする修正を入れたが、「変換の前で widget を実際に追加・更新する場合は問題が残り、エディタ側でできることは少ない（DOM の選択を直すと変換が中断される）」。
- `EditorView.composing`（変換中で、かつ変換中に 1 回以上変更があった）と `EditorView.compositionStarted`（変換状態に入っている。Android ではカーソルを単語に置くだけでも true になる）が公式 ref にある。
- 「変換中は decoration を更新しない」と公式が書いている箇所は見つからなかった。

推奨・解釈（事実ではない）: (1) 変換中（`view.composing` / `compositionStarted`）は記号の再計算を止め、`compositionend` 後に 1 回だけ再計算する。(2) カーソル行の「記号を出す」状態は変換を始める前に確定しているので、変換中に行のスタイルを動かさない。(3) Safari と macOS 標準の日本語 IME で実機確認する。rich-markdoc には (1) が無い。SilverBullet の hide_mark.ts にも見当たらなかった（ソース全体の検索は GitHub のコード検索が認証必須で未実施）。

### A5. 各機能に使う公式の部品

| 機能 | 部品 |
| -- | -- |
| 箇条書きの継続（Enter） | `@codemirror/lang-markdown` の `insertNewlineContinueMarkup`（引用・リストの記号を引き継ぎ、記号だけの行で Enter なら記号を消す）。`markdown()` は既定で `markdownKeymap`（Enter→insertNewlineContinueMarkup、Backspace→deleteMarkupBackward）を `Prec.high` で入れる（`addKeymap: false` で無効化）。※公式の注意: Markdown 以外の文脈では何もしないので Enter の唯一の割り当てにしない |
| Tab / Shift+Tab の字下げ | `@codemirror/commands` の `indentWithTab`（Tab→indentMore、Shift-Tab→indentLess）。公式の Tab の例ページ: CodeMirror は既定で Tab を扱わない（キーボードトラップ回避）。Tab を割り当てるなら、Esc の後に Tab で抜けられること、`toggleTabFocusMode`（Ctrl-m、macOS は Alt-Shift-m）の存在をドキュメントに書くよう求めている。`indentUnit` で字下げ幅を決める |
| `[[` の候補表示 | `@codemirror/autocomplete` の `autocompletion({ override: [source] })`。source は `(context: CompletionContext) => CompletionResult \| Promise \| null`。`context.matchBefore(/\[\[[^\]]*/)` でカーソル直前の一致を取る。`activateOnTyping`（既定 true）、`completeFromList` もある |
| 画像を行の中に表示 | `WidgetType` を継承（`toDOM`・`eq`・`ignoreEvent`）。`Decoration.widget({widget, side})`（インライン、または `block: true`）か、`Image` ノードを `Decoration.replace({widget})` で置き換える。画像の高さが変わるので、ブロック widget は StateField 側で出す（A2 の制約） |
| リンクを押して移動 | `EditorView.domEventHandlers({ mousedown(e, view) {...} })`。位置は `view.posAtCoords` / `view.posAtDOM`。`syntaxTree` で Link/URL/`[[ ]]` を判定。編集中の誤動作を避けるため Cmd+クリックにするのは設計判断（公式の指定ではない） |
| 貼り付けた URL をリンク化 | lang-markdown の `pasteURLAsLink`（`markdown()` が既定で有効） |

出典: https://codemirror.net/docs/ref/ 、https://codemirror.net/examples/decoration/ 、https://codemirror.net/examples/tab/ 、lang-markdown の dist/index.js（jsdelivr）

### A6. ビルドなしで CDN から読む（jsdelivr）

実物の確認（`curl https://cdn.jsdelivr.net/npm/<パッケージ>@<版>/+esm` の中身の import 行）:
- `@codemirror/view@6.44.3/+esm` は `@codemirror/state@6.7.6` を読む。
- `@codemirror/language@6.13.1/+esm` は `@codemirror/view@6.43.14`、`@lezer/common@1.5.3`、`style-mod@4.1.4` を読む。
- `@codemirror/autocomplete@6.20.4/+esm` と `@codemirror/commands@6.11.2/+esm` は `@codemirror/view@6.43.15` を読む。
- `@codemirror/lang-markdown@6.5.3/+esm` は `@codemirror/view@6.44.2`、`@lezer/common@1.5.7`、`@lezer/markdown@1.8.2` を読む。
- `@lezer/markdown@1.8.3/+esm` は `@lezer/common@1.5.7` を読む。
- つまり +esm の形では `@codemirror/view` が 6.43.14 / 6.43.15 / 6.44.2 / 6.44.3 の別 URL になり、同じライブラリのモジュールが複数読み込まれる（ES モジュールは URL ごとに別インスタンス）。`@lezer/common` も 1.5.3 と 1.5.7 の 2 つ。CodeMirror は公式にも「同じパッケージを 2 つ読み込むと instanceof や拡張の識別が合わず壊れる」と注意している（CodeMirror の既知の落とし穴として広く知られている。ただし今回、公式ページでその文言そのものは確認していない）。**+esm をそのまま使うのは避ける**、が実物から言える結論。
- `/+esm` ではなく `https://cdn.jsdelivr.net/npm/<パッケージ>@<版>/dist/index.js`（素のファイル）は、中の import が `from '@codemirror/state'` のような**素の指定子**のまま残っている（view と lang-markdown の dist/index.js で確認）。

作れる解決策（推奨・解釈。実ブラウザでの動作確認は、ブラウザ内でのスクリプト実行が自動判定で拒否されたため未実施）:
1. **import map で 1 つにそろえる**: 素の dist/index.js を使い、全ての指定子を 1 つの版へ割り当てる。依存の閉包を実物から辿った結果は以下（版は調査日時点の最新。jsdelivr の URL は `https://cdn.jsdelivr.net/npm/` の後に続ける）:
   - @codemirror/state@6.7.6/dist/index.js、@codemirror/view@6.44.3/dist/index.js、@codemirror/language@6.13.1/dist/index.js、@codemirror/commands@6.11.2/dist/index.js、@codemirror/autocomplete@6.20.4/dist/index.js、@codemirror/lang-markdown@6.5.3/dist/index.js、@codemirror/search@6.7.3/dist/index.js
   - @lezer/common@1.5.7/dist/index.js、@lezer/highlight@1.2.5/dist/index.js、@lezer/markdown@1.8.3/dist/index.js、@lezer/lr@1.4.14/dist/index.js、@lezer/html@1.3.14/dist/index.js、@lezer/css@1.3.9/dist/index.js、@lezer/javascript@1.5.8/dist/index.js
   - @codemirror/lang-html@6.4.12、lang-css@6.3.1、lang-javascript@6.2.5（各 /dist/index.js）、@codemirror/streamparser@6.0.0/dist/index.js
   - style-mod@4.1.5/src/style-mod.js、w3c-keyname@2.2.8/index.js、crelt@1.0.7/index.js、@marijn/find-cluster-break@1.0.4/src/index.js
   - import map は `<script type="importmap">` を最初のモジュールより前に置く。Safari・Chrome・Firefox の現行版は対応（一般知識で、今回は確認していない）。
2. **自前で 1 ファイルにまとめたものを同梱する**（esbuild で 1 回だけ束ね、成果物をリポジトリに入れる）。ビルド工程は開発者側の 1 回だけで、利用者には要らない。確実さはこちらが上。ただし「ビルドの手順を持たない」方針とは外れる。
3. lang-markdown が `lang-html` を引き連れるため、markdown 用だけでも約 20 ファイルになる。import map 方式は初回の読み込み回数が多い（HTTP/2 だが）。

確かめられなかった点: import map 方式で実際にエディタが動くこと。unpkg・cdnjs の挙動は調べていない（jsdelivr で足りたため）。

### A7. ノート間のつながりを図にする部品（npm の最新版・ライセンスを確認）

| 部品 | 版 | ライセンス | 依存 | 備考 |
| -- | -- | -- | -- | -- |
| d3-force | 3.0.1 | ISC | d3-dispatch, d3-quadtree, d3-timer | 力学配置の計算だけ。描画は自前（canvas/SVG）。軽量 |
| d3（全体） | 7.9.2 | ISC | 多数 | d3-force + d3-zoom + d3-drag + d3-selection で図が作れるが大きい |
| force-graph | 1.52.1 | MIT | d3-force-3d ほか多数 | canvas で描画、ズーム・ドラッグ込み。依存が多い（CDN の +esm で 1 ファイルにまとめて読むのが現実的） |
| cytoscape | 3.35.1 | MIT | なし | 依存ゼロ。レイアウトは別パッケージも要る（標準は grid・circle・concentric 等。力学配置は cose が標準に含まれる） |
| vis-network | 10.2.0 | Apache-2.0 または MIT | なし | 依存ゼロ |
| sigma + graphology | 4.1.2 / 0.26.0 | MIT | events 等 | WebGL。大規模向け |

jsdelivr で読めるかは、npm にある全パッケージが jsdelivr 経由で配信されることから可能と考えられるが、各部品の個別 URL は確認していない。推奨・解釈: 数千ノート以下なら **d3-force（単独）＋自前の canvas 描画**が依存最小。

---

## B. Claude Code を子プロセスとして呼ぶ（画面なし実行）

確認した版: `claude --version` = 2.1.346。情報源: https://code.claude.com/docs/en/headless.md 、https://code.claude.com/docs/en/cli-reference.md 、https://code.claude.com/docs/en/agent-sdk/typescript.md 、https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode.md 、https://code.claude.com/docs/en/permission-modes.md 、`claude --help`。**この調査では `claude -p` を実行していない。**以下の出力の形は公式資料の記述で、実行して確かめていない。

### B1. 入出力
- `--output-format`: `text`（既定）/ `json`（最後に結果 1 つ。`result`・`session_id`・`total_cost_usd`・`is_error` など）/ `stream-json`（1 行 1 JSON）。
- `--include-partial-messages`: `stream-json` と `-p` のときだけ。トークンの途中経過が来る。
- 公式の例は `--output-format stream-json --verbose --include-partial-messages` と必ず `--verbose` を付ける。`--verbose` が必須かどうかの明文は見つからなかった（付けておくのが安全）。
- ストリームの行の種類（SDKMessage の型）:
  - `{"type":"system","subtype":"init", session_id, model, tools, cwd, permissionMode, mcp_servers, slash_commands, claude_code_version, ...}`（最初。hook 実行時は hook 系イベントが先に来ることがある）
  - `{"type":"assistant", message: {content:[{type:"text"|"tool_use"...}]}, parent_tool_use_id}`
  - `{"type":"user", message:{... tool_result ...}}`（ツール結果）
  - `{"type":"stream_event", event: <Anthropic の raw stream event>, ...}`（`--include-partial-messages` 時のみ。テキストは `event.type=="content_block_delta"` かつ `event.delta.type=="text_delta"` の `event.delta.text`。公式の jq 例は `select(.type=="stream_event" and .event.delta.type?=="text_delta") | .event.delta.text`）
  - `{"type":"result","subtype":"success"|"error_max_turns"|"error_during_execution"|"error_max_budget_usd"|..., is_error, result, session_id, total_cost_usd, usage, permission_denials, ...}`（終了）
  - `{"type":"system","subtype":"api_retry", attempt, max_retries, retry_delay_ms, error_status, error}`、`permission_denied` など多数の system/補助メッセージ
  - 注意（公式）: `result` は `type` で探す。タスク通知などが result の後に来て次のターンが始まることがある。認証エラーなど API エラーのときは `is_error: true` でも `subtype` は `"success"` のまま。使う前に `is_error` を見る。
- 終了コード: 成功 0、失敗は 0 以外。未ログインなど「実行中の失敗」は結果として標準出力に出る（stderr ではない）。不正なフラグは実行前に stderr。

### B2. 会話を続ける
- `--resume <session-id>`（セッション ID は init か result の `session_id`）、`--continue`（現在のフォルダの直近。`-p` 付きなら `-p` で作ったものも含む）、`--session-id <uuid>`（最初から ID を指定）、`--fork-session`（再開時に別 ID にする）。`--resume` には `.jsonl` の絶対パスも渡せる。
- **1 つのプロセスを立てたまま続けて話す**: `-p --input-format stream-json --output-format stream-json --verbose`。標準入力に 1 行 1 JSON を送る。形（SDKUserMessage）: `{"type":"user","message":{"role":"user","content":"本文"},"parent_tool_use_id":null}`（`session_id`・`uuid`・`priority` は任意）。`--replay-user-messages` で送った発言が標準出力に echo される。`--max-turns` は stream-json 入力でも使える。
- 標準入力を閉じると実行が終わる（公式: 「stdin が閉じた後」）。入力を閉じて標準出力も閉じると背景処理が止まる注意がある。
- 実務の分かれ目（推奨・解釈）: 発言ごとに `claude -p --resume <id> --output-format stream-json ...` を起動する方式は単純で、プロセスが残らない。常駐させる方式は 2 回目以降の起動時間が省けるが、プロセス管理（終了・異常）が要る。まず発言ごとの起動で始めるのが安全。

### B3. 読むだけに絞る
- `--tools "Read,Grep,Glob,WebSearch,WebFetch"`: 使える**組み込みツール**を限定（`""` で全部無し）。**macOS では Glob と Grep は既定の集合に含まれない**ので、使うなら明示する。MCP のツールには効かない（消すには `--disallowedTools "mcp__*"` か `--strict-mcp-config`）。
- `--allowedTools "Read" "Grep" "Glob" "WebSearch" "WebFetch"`: 確認なしで実行を許す（これは利用可能範囲の制限ではない）。
- `--disallowedTools "Bash" "Edit" "Write" "NotebookEdit"`: 裸のツール名なら文脈から外れる。
- `--permission-mode` の値: `default`（`manual` は別名）、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions`。
  - `dontAsk`: 事前許可したツールと作業フォルダ内の読み取り以外、確認が要るものは全部拒否。公式の例: `claude -p "..." --permission-mode dontAsk --allowedTools "Bash(npm test)" "Read"`。
  - `plan`: 読むだけ…ではない。公式: 計画中のシェルコマンドはファイルを変えられる。読み取り専用の保証には使えない。
- `--permission-prompts none`: 確認ダイアログを出さず自動拒否（v2.1.259 以降）。アプリ側で許可の応答を作らない場合に使う。
- 推奨・解釈: `--tools "Read,Grep,Glob,WebSearch,WebFetch" --permission-mode dontAsk --allowedTools "Read" "Grep" "Glob" "WebSearch" "WebFetch" --permission-prompts none --disallowedTools "mcp__*"`（ツールそのものを渡さないので、書き換え手段が存在しない状態になる）。この組み合わせの実動作は未確認。
- 読むだけのとき、`Read` は作業フォルダ外のファイルを「Manual」では確認付きで扱う（tools-reference）。ノートのフォルダを `--add-dir` で渡すか、作業フォルダにする。

### B4. 作業フォルダと `--add-dir`
- 子プロセスの cwd（起動したフォルダ）が作業フォルダ。CLAUDE.md は「作業フォルダと、その上のフォルダ」から起動時に読み込まれる（ファイルシステムのルートは除く）。サブフォルダの CLAUDE.md はそのフォルダのファイルを読んだときに読み込まれる。ユーザーの `~/.claude/CLAUDE.md` や設定の hooks・MCP・スキルも既定では読み込まれる。
- `--add-dir <パス...>`: 追加の作業フォルダ（読み書きのアクセスを与える。`.claude/` の設定は大半を読み込まない）。
- `--bare`: CLAUDE.md・hooks・スキル・MCP の自動探索を止める。**ただし `--bare` は購読のログイン（OAuth・キーチェーン）を使わない。`ANTHROPIC_API_KEY` が必要**。購読で使う前提なら `--bare` は使えない。代わりに `--setting-sources`（user,project,local の絞り込み）、`--strict-mcp-config`、`--disable-slash-commands` で絞る。
- 公式の警告: `--bare` なしの `claude -p` は、プロジェクトの `.claude/settings.json` の hooks と `.mcp.json` の MCP を、信頼ダイアログ無しで実行する。**他人のノートのフォルダを cwd にするときは要注意**（ノートの中に `.claude/` があると実行される）。`--setting-sources user` のように project を外すのが対策候補（推奨・解釈）。

### B5. 役割・モデル
- `--append-system-prompt "<文>"`（既定のプロンプトに足す）、`--append-system-prompt-file <ファイル>`、`--system-prompt`（全置き換え）。
- `--model <別名または完全名>`（別名: sonnet / opus / haiku / fable）、`--effort <low|medium|high|xhigh|max>`、`--max-budget-usd`、`--max-turns`。
- `--system-prompt-snapshot`（既定 on）: 会話の最初のプロンプトを記録して、再開時も同じものを使う。再開時に `--append-system-prompt` を変えても反映されない。

### B6. ログインの確認
- `claude auth status`: 既定で JSON（`loggedIn`、`authMethod`（none / claude.ai ほか）、`apiProvider`、`configDirectory` など）。`--text` で文章。**ログイン済みは終了コード 0、未ログインは 1**（公式）。実物（2.1.346）で JSON が出て終了コード 0 になることを確認。JSON にメールアドレスなどの個人情報が含まれるので、画面やログに出さない。
- 未ログインで `claude -p` を実行したときの出力は未確認（公式は「実行中の失敗として標準出力に結果で出る」とのみ）。
- 入っていないとき: シェルの「command not found」（終了コード 127。一般的な挙動）。`command -v claude` で先に確認できる。
- `claude` の場所: 子プロセスを起動するアプリは PATH が通っていないことがあるので、`~/.local/bin/claude` などの探索が要る（一般知識。今回は環境の都合で未確認）。

---

## C. Claude のデスクトップアプリのキーボードショートカット

- Mac 版のショートカットの**一覧は、support.claude.com で見つからなかった**（`support.claude.com` を対象にした検索で、全体の一覧を載せた記事は出なかった）。
- 確認できた断片（検索結果の要約。原文のページは個別には開いていない）:
  - クイックエントリ: 既定は Option の 2 回押し（Option+Space か任意のショートカットに変更可）。音声入力は Caps Lock（変更・無効化可）。https://support.claude.com/en/articles/12626668-use-quick-entry-with-claude-desktop-on-mac
  - クイックライト（ベータ）: 右 Command 長押しで音声入力など。https://support.claude.com/en/articles/18981055-use-quick-write-in-claude-desktop
  - Claude Docs のショートカット一覧: https://support.claude.com/en/articles/17458093-claude-docs-keyboard-shortcuts
  - アーティファクトのキーボード操作: https://support.claude.com/en/articles/17457950-use-artifacts-with-a-keyboard-or-screen-reader （F6 / Cmd+F6 で次の編集領域）
- サイドバーの開閉・新規会話・検索・設定などの具体的なキーは、確かめられていない。アプリの「ヘルプ」メニューやメニューバーの表示を実機で見るのが確実。

確かめられなかった点: 上記のとおり一覧そのもの。
