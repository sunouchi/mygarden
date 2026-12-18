# Obsidian / Obsidian Publish 仕様調査

調べた日: 2026-12-19。一次資料は公式ヘルプの原文（GitHub の公開リポジトリ `obsidianmd/obsidian-help` の `en/` 配下の Markdown）。ヘルプ上の URL は各ページ冒頭の `permalink` から組み立てた（`https://help.obsidian.md/<permalink>`）。原文は `https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/<パス>.md` で取得した。

書き方の約束:
- 「事実」は公式ヘルプの原文で確かめたものだけ。
- 「確かめられなかった点」は、公式ヘルプに書かれていなかったもの。公式以外の情報は使っていない。実機で動かして確かめる必要がある。

---

## 1. ライブプレビュー（Live Preview）の動き

### 事実
- 画面には「ビュー」と「モード」の 2 段がある。ビューは「閲覧（Reading view）」と「編集（Editing view）」。編集ビューの中に、モードとして「ライブプレビュー」と「ソースモード」がある。
- ライブプレビューは、書式を付けた状態でその場に表示し、Markdown の記号の大半を隠す。カーソルが書式の付いた部分に入ると、元の記号が見えて編集できる。
- 既定の編集モードはライブプレビュー。設定 → エディタ →「Default editing mode」で変えられる。新しいタブを閲覧ビューで開くか編集ビューで開くかは「Default view for new tabs」。
- ソースモードは、記号をすべてそのまま見せる。
- 切り替えは `Cmd+E`（閲覧 ⇔ 編集）。ライブプレビュー ⇔ ソースモードの切り替えには、コマンド「Toggle Live Preview/Source mode」にホットキーを割り当てる（既定では割り当て無し）。ステータスバーの切り替えアイコンもある。
- 各記法の書き方（記号そのものの仕様）:
  - 見出し: 行頭に `#` を 1〜6 個。
  - 太字 `**…**` または `__…__`、斜体 `*…*` または `_…_`、太字＋斜体 `***…***`、取り消し線 `~~…~~`、ハイライト `==…==`。ハイライトは `==` の直後に色の絵文字（🔴🟠🟡🟢🔵🟣）を置くと色が付く。ライブプレビューでハイライトの中にカーソルを置くと色見本が出る。`\` を前に付けると記号が効かず文字として出る。
  - 箇条書き: 行頭に `-`・`*`・`+`。番号つき: `1.` または `1)`。タスク: `- [ ]` / `- [x]`（括弧の中は任意の 1 文字でよい。閲覧ビューではチェックボックスを押して切り替えられる）。
  - 入れ子: 項目をインデントする。`Tab` / `Shift+Tab` で選択中の項目のインデントを上げ下げする。
  - 引用: 行頭 `>`。コールアウトは引用の 1 行目に `[!種類]`。`+` / `-` を付けると折りたたみ可（`+` が開いた状態、`-` が閉じた状態）。入れ子も可。ライブプレビューでコールアウト名を右クリックすると種類を変えられる。コマンド「Insert callout」で挿入、選択範囲を包むこともできる。
  - 水平線: `***`・`---`・`___`（3 個以上。空白区切りも可）。
  - コード: インライン `` ` ``、ブロックは 3 個以上のバッククォートかチルダ、またはインデント（`Tab` か空白 4 つ）。入れ子にするときは外側の囲みの記号を内側より多くする。
  - 表: `|` と `-` で書く。ライブプレビューでは表を右クリックして行・列の追加・削除・並べ替え・文字位置の指定ができる。コマンド「Insert table」または右クリック → Insert → Table で挿入。セル内の `|`（別名付きリンクや画像サイズ指定）は `\|` と書く。
  - 水平線・表などのほか、Mermaid の図（` ```mermaid `）、数式（`$$…$$`、行内は `$…$`）、脚注 `[^id]`、コメント `%%…%%`（編集ビューでのみ見える）。行内脚注 `^[…]` は閲覧ビューでだけ動き、ライブプレビューでは動かない。
  - Markdown の中の HTML の中では Markdown は処理されない。
- 改行: `Enter` 1 回は同じ段落の続き扱い（既定では画面上は改行されて見えるが、閲覧ビューの出力では段落の続き）。段落内の改行は行末に空白 2 つか `Shift+Enter`。設定「Strict line breaks」で標準仕様に合わせられる。
- 折りたたみ: 見出しとインデントしたリストを、左の矢印で折りたためる（既定で有効。設定で個別に切れる）。コマンド「Fold all headings and lists」「Unfold all headings and lists」「Fold more」「Fold less」。
- プロパティの表示（設定 → エディタ →「Properties in document」）: Visible（既定。ノート先頭に表で表示）、Hidden、Source（YAML をそのまま表示）。チェックボックス型のプロパティはライブプレビューでチェックボックスとして出る。
- ファイル先頭に `---` と打つとプロパティの欄ができる。

### 出典
- https://help.obsidian.md/edit-and-read
- https://help.obsidian.md/syntax
- https://help.obsidian.md/advanced-syntax
- https://help.obsidian.md/callouts
- https://help.obsidian.md/folding
- https://help.obsidian.md/properties
- https://help.obsidian.md/obsidian-flavored-markdown

### 確かめられなかった点
- 「どの記号が、カーソルがどこにあるときに見えるか」の要素別の規則（見出しの `#` はカーソルが行にあるときだけか、太字の `**` はカーソルが太字の範囲内か行内か、リンクの `[[ ]]` や URL、画像の `![[ ]]`、コードブロックの囲み、引用の `>`、水平線の `---` など）は、公式ヘルプに書かれていない。書かれているのは「カーソルが書式の付いた内容に入ると記号が見える」という一般論だけ。要素別の挙動は実機（ライブプレビュー）で確かめる必要がある。
- 行頭の `# ` や `- ` を打った瞬間に書式へ変わる入力の挙動（オートフォーマット）の詳細。ヘルプには箇条書きの自動継続（行末で `Enter` を押すと次の項目が出る等）の説明も無い。
- ブロック単位（コールアウト、表、コードブロック）で、カーソルが入ったときにブロック全体が生の Markdown になるか、一部の記号だけ見えるか。

---

## 2. リンク

### 事実
- 形式は 2 つあり、同じリンク先を指す。
  - wikilink: `[[Three laws of motion]]`（拡張子 `.md` は付けても付けなくてもよい）。
  - Markdown リンク: `[Three laws of motion](Three%20laws%20of%20motion.md)`（`.md` は付けても付けなくてもよい。リンク先は URL エンコードが必要。空白は `%20`）。
- 既定ではリンクを自動生成するときに wikilink を使う（コンパクトなため）。設定 → Files and links →「Use Wikilinks」を切ると、Markdown リンクを自動生成する。切っても `[[` と打つ補完は使え、選ぶと Markdown リンクが作られる。互換性が大事なら Markdown リンクを使う、とヘルプにある。
- 設定「New link format」: 自動生成するリンクの形。Shortest path when possible（一意に決まる最短のパス。既定のラベル）、Relative path to file（現在のファイルからの相対）、Absolute path in vault（保管庫の根からの絶対）の 3 択。
- フォルダ内のノートへは、保管庫の根からのパスを `/` 区切りで書く（Windows でも `/`）。`[[Projects/Three laws of motion]]`。
- 使えない文字: `# | ^ : %% [[ ]]` を含む名前はリンクとして動かないことがある。避けるよう勧めている。
- Markdown 以外のファイルへのリンクは拡張子が必要（`[[Figure 1.png]]`）。
- 表示名（エイリアス）: wikilink は `[[Example|Custom name]]`、見出し付きは `[[Example#Details|Section name]]`。Markdown リンクは `[Custom name](Example.md)`。
- ノートの別名（`aliases` プロパティ）を付けると、リンクの候補に別名が出る（曲がった矢印のアイコン付き）。選ぶと `[[Artificial Intelligence|AI]]` の形で入る（別名だけを `[[AI]]` と書く形にはしない。他アプリとの互換のため）。別名は「リンクされていない言及」の検出にも使われる。
- 見出しへのリンク: `[[ノート#見出し]]`、同じノート内は `[[#見出し]]`、子見出しは `#` を重ねる（`[[Help and support#Questions and advice#Report bugs and request features]]`）。`[[##` で保管庫全体の見出しを検索、`[[## team]]` のように絞れる。
- ブロックへのリンク: `[[ノート#^ID]]`。段落は行末に「空白＋`^ID`」。リスト・引用・コールアウト・表のような構造のあるブロックは、`^ID` を別の行に置き、前後を空行にする。リストの特定の行は、その項目の直後に置く。`^` を打つと候補が出る。`[[^^block]]` で保管庫全体のブロックを検索。ID に使えるのは英字 A-Z a-z、数字、ハイフンだけ。人が読める ID（`^quote-of-the-day`）も付けられる。引用・コールアウト・表の「一部分」へのリンクは非対応。ブロック参照は Obsidian 独自で、他アプリでは動かない。
- 埋め込み（`!` を前に付ける）:
  - ノート: `![[Internal links]]`。見出し・ブロックも埋め込める（`![[ノート#^id]]`）。元ファイルを直すと表示も更新される。
  - 画像: `![[Engelbart.jpg]]`。大きさは `![[Engelbart.jpg|100x145]]`（幅x高さ）または幅だけ `![[Engelbart.jpg|100]]`（縦横比を保つ）。外部の画像は `![250](https://…)`（Markdown 形式。同じ幅・高さの指定が使える。`![alt|100x145](URL)` の形も使える）。
  - 音声: `![[file.ogg]]`。PDF: `![[Document.pdf]]`、ページ指定 `#page=3`、高さ（px）指定 `#height=400`、両方なら `#page=3&height=400`。キャンバス: `![[My canvas.canvas]]`（図形だけ表示され、カード内の文字は出ない）。
  - 検索結果の埋め込み: ` ```query ` コードブロック。
  - デスクトップでは、対応ファイルをエディタにドラッグ＆ドロップすると自動で埋め込まれる。
- まだ無いノートへのリンク: 作ることができる。リンクの色は、存在するノートより薄い（「より控えめな色」とヘルプにある）。そのリンクを `Cmd` を押しながらクリックすると、ノートが作られて開く。フォルダ付きのパスでリンクした場合は、そのフォルダにノートが作られる（既定の新規ノートの置き場は使われない）。
- ファイル名を変えたとき: 既定でリンクが自動更新される（ノートの名前の変更は `F2` またはタイトルを選ぶ、ファイルエクスプローラの右クリック → Rename）。設定「Automatically update internal links」を切ると、変更後に更新するかどうかを尋ねられる。
- リンクの開き方: クリックで同じタブ、`Cmd`＋クリックで新しいタブ（ソースモードでは `Cmd+Shift`）、`Cmd+Option` で新しいタブグループ、`Cmd+Option+Shift` で新しいウィンドウ。
- ホバー表示: コア機能「Page preview」。既定で有効。編集ビューではリンクの上で `Cmd` を押しながらホバーするとプレビューが出る。設定で「`Cmd` を押したときだけ」にもできる。
- 外部リンク: `[表示名](https://…)`。空白を含む URL は `%20` か `< >` で囲む。

### 出典
- https://help.obsidian.md/links
- https://help.obsidian.md/embeds
- https://help.obsidian.md/aliases
- https://help.obsidian.md/syntax
- https://help.obsidian.md/link-notes
- https://help.obsidian.md/manage-notes
- https://help.obsidian.md/plugins/page-preview
- https://help.obsidian.md/tabs
- 設定の項目名は Settings ページ（https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/User%20interface/Settings.md）

### 確かめられなかった点
- 同じ名前のノートが複数あるときのリンク先の決まり方（「最短パス」の判定が曖昧になったときの優先順位）。公式ヘルプには「Shortest path when possible = 一意な最短パス」とあるだけで、同名ノートの競合規則は書かれていない。
- 同名の添付ファイルの扱い、同名ノートがあるときの `[[名前]]` の解決先。
- 「Shortest path when possible」のとき、保管庫の根にあるノートと入れ子のノートで名前がぶつかった場合の挙動。
- リンクテキストの中の大文字小文字の扱い。

---

## 3. プロパティ

### 事実
- YAML 形式で、ファイル先頭の `---` と `---` の間に書く。名前と値は「`name: value`」（コロンの後に空白）。順序は関係ないが、名前はノート内で一意。JSON で書いても読み込まれ、YAML として保存される。
- 追加の方法: コマンド「Add file property」、`Cmd+;`、ノートの「その他のオプション」メニュー、ファイル先頭に `---` と打つ。
- 型は 7 種類。Text（1 行の文字。Markdown は描画されず、`#` でタグにもならない）、List、Number（式は不可。整数・小数）、Checkbox（`true` / `false`。値が空だと不定で、たいてい false 扱い）、Date（`2020-08-21`）、Date & time（`2020-08-21T10:30:00`）、Tags（`tags` プロパティ専用。他の名前には付けられない）。
- 型は「プロパティ名」に対して保管庫全体で 1 つ。型の管理は「Properties view」（コア機能）で行う。名前の変更もそこで右クリック。
- 内部リンクをプロパティに書くときは、引用符で囲む（`link: "[[Episode IV]]"`、リストの中も同じ）。Obsidian が手入力時に自動で付ける。
- 標準のプロパティ: `tags`（リスト）、`aliases`（リスト）、`cssclasses`（リスト）。古い単数形の `tag` / `alias` / `cssclass` は 1.4 で非推奨になり、1.9 で標準プロパティとしての対応が外れる（ヘルプの記述）。一括変換にコア機能「Format converter」。
- Obsidian Publish 用のプロパティ:
  - `publish`: `true` でそのノートを公開対象に自動で入れる。`false` で公開の一覧から外す。
  - `permalink`: 公開サイトの URL を決める（例: `permalink: about` → `…/<サイト>/about`）。元の URL でアクセスするとそこへ転送される。
  - `description`: リンクプレビュー用の説明。未設定なら本文から自動生成。
  - `image` / `cover`: リンクプレビュー用の画像（同じ働き。どちらか 1 つだけ使う）。公開済みの画像へのパス（保管庫の根からの絶対パス。大文字小文字が区別される）か、外部 URL。
- 非対応: 入れ子のプロパティ（ソースモードで見る）、プロパティの一括編集、プロパティ内の Markdown。
- 検索では `[プロパティ名]`、`[プロパティ名:値]`、`[プロパティ名:null]` などで使える。テンプレートにも入れられる。
- 日付型は、Daily notes 機能が有効だと、該当日のデイリーノートへのリンクとして働く。

### 出典
- https://help.obsidian.md/properties
- https://help.obsidian.md/aliases
- https://help.obsidian.md/tags
- https://help.obsidian.md/publish/social-share
- https://help.obsidian.md/publish/permalinks
- https://help.obsidian.md/publish/publish
- https://help.obsidian.md/plugins/search

### 確かめられなかった点
- `title`・`date` など、上に挙げた 3 つ（`tags`・`aliases`・`cssclasses`）以外に Obsidian が特別扱いする名前があるか（ヘルプには挙がっていない）。
- 値の欠けや型違い（例: `aliases` を文字列で書いた場合）の読み込み時の挙動。
- Bases（`.base`）側でのプロパティの使い方は今回調べていない。

---

## 4. つながりを見る機能

### 事実
- バックリンク（コア機能 Backlinks。右サイドバーのタブ）: 開いているノートへのリンクを持つ他のノートを一覧する。「Linked mentions」（リンクあり）と「Unlinked mentions」（ノート名と一致するが、リンクになっていない箇所）の 2 つの折りたたみ区画がある。折りたたみ、前後の文脈の量、並べ替え、絞り込み入力欄がある。特定のノートに固定した「リンク付きバックリンクタブ」も開ける（コマンド「Open backlinks for the current note」）。ノート本文の下に出すこともできる（コマンド「Toggle backlinks in document」、または設定「Backlink in document」）。
- 発信リンク（コア機能 Outgoing links。右サイドバー）: 「Links」（開いているノートのリンク一覧）と「Unlinked mentions」（本文の中にある、他のノートの名前や別名と一致する語）。ボタンを押すとリンクにできる。同名の別ノートがあり得るので、ホバーでフルパスが出る。
- 別名は、リンクされていない言及の検出に使われる。言及をリンクにすると `[[正式名|別名]]` の形になる。
- グラフビュー（コア機能 Graph view。コマンド「Open graph view」）: 円がノート、線が内部リンク。多くから参照されるノートほど大きくなる。ホバーでつながりを強調、クリックで開く、右クリックでメニュー。拡大縮小はマウスのホイールまたは `+` / `-` キー、移動はドラッグか矢印キー。
  - 設定 Filters: Search files（検索語で絞る。検索の演算子が使える）、Tags、Attachments、Existing files only（実在するノートだけ。リンク先が無いノートを除く）、Orphans（リンクの無いノート）。
  - 設定 Groups: 検索語ごとに色を付ける。
  - 設定 Display: Arrows（向き）、Text fade threshold、Node size、Link thickness、Animate（作成順の時間経過のアニメーション）。
  - 設定 Forces: Center force、Repel force、Link force、Link distance。
  - ローカルグラフ（コマンド「Open local graph」、ノートの「その他のオプション」→ Open linked view）: 開いているノートにつながるノートだけを出す。グローバルと同じ設定に加え、「深さ」のスライダーがある。深さを 1 つ上げるごとに、前の深さで出たノートにつながるノートが加わる。
  - Excluded files にマッチするファイルは、グラフ・検索・リンクされていない言及に出ない。
  - Mermaid 図の中のリンクは、グラフビューには出ない。
- 「アウトライン」（コア機能 Outline）は見出しの一覧。見出しのドラッグで本文の節を並べ替えられる。リンクされたビュー（ローカルグラフ・Backlinks・Outline）は、ノートのタブに紐づけて開ける。
- タグ: 本文の `#tag` と `tags` プロパティ。階層タグは `/`（`#inbox/to-read`）。タグ名の大文字小文字は区別しない。タグには数字だけの名前は使えず、空白も使えない。

### 出典
- https://help.obsidian.md/plugins/backlinks
- https://help.obsidian.md/plugins/outgoing-links
- https://help.obsidian.md/plugins/graph
- https://help.obsidian.md/plugins/outline
- https://help.obsidian.md/tabs
- https://help.obsidian.md/tags
- https://help.obsidian.md/aliases
- https://help.obsidian.md/advanced-syntax

### 確かめられなかった点
- 「リンクされていない言及」の一致の規則（大文字小文字、部分一致、日本語など空白で区切らない文字での単語境界）。
- グラフの既定の深さの値、およびノード数が多いときの性能や上限。
- グラフ上でのリンク（wikilink と Markdown リンク、埋め込み、プロパティ内リンク）のうち、どれを線として数えるか。（ヘルプは「内部リンクを線にする」とだけ書いている。）

---

## 5. 画面の構成

### 事実
- ワークスペースの要素（デスクトップ）: リボン（左端。新しい保管庫では既定で非表示）、左右のサイドバー（折りたため、タブグループに分けられる）、中央のタブグループ（縦にも横にも分割できる）、ノート右上の「その他のオプション」メニュー、ステータスバー（右下）。
- リボン: よく使う操作のアイコンの列。ドラッグで並べ替え、右クリックで項目の非表示、View メニューや設定（Interface → Show ribbon）で全体の表示切り替え。リボンの配置は `workspace.json` / `workspace-mobile.json` に保存され、設定を同期すると他の端末にも反映される。
- サイドバー: プラグインが作るタブ（バックリンク、発信リンク、ファイルエクスプローラなど）を置く。ノートをドラッグして置くこともできる。サイドバーのタブはピン留めでき、ピン留めしたパネルは最後に選んだノートに留まる。
- タブ: ブラウザのタブに近い。新規 `Cmd+T`。ドラッグで並べ替え・別のタブグループへの移動・別ウィンドウ化。右クリックで Split right / Split down（分割）、Pin（固定。固定したタブからのリンクは別タブで開く）。次のタブ `Ctrl+Tab`、前 `Ctrl+Shift+Tab`、左から 1〜8 番目は `Cmd+1`〜`8`、最後のタブは `Cmd+9`、閉じたタブを開き直すのは `Cmd+Shift+T`。タブのスタック表示（Andy Matuschak の「sliding notes」にヒントを得たと書かれている）。レイアウトの保存・復元はコア機能「Workspaces」。
- ファイルエクスプローラ（コア機能）: 新規ノート・新規フォルダ、並べ替え（名前・更新日時・作成日時の昇順/降順）、開いているノートの自動表示（Auto-reveal）、全展開/全折りたたみ、右クリックのメニュー（Open in new tab、Open to the right、Open in new window、Duplicate、Move file to…、Bookmark…、Rename…、Delete、Reveal in Finder、Copy path、Publish current file など）。ドラッグ＆ドロップで移動。`Option` クリックで複数選択、`Shift` クリックで範囲選択。ファイルをノートへドラッグするとリンクができる。
- クイックスイッチャー（コア機能）: `Cmd+O`。名前または別名で検索し、`Enter` で開く。文字を飛ばしても一致する（あいまい一致）。一致するノートが無ければ `Enter` でその名前のノートを作る。一致があっても `Shift+Enter` で、入力どおりの名前のノートを作る。`Cmd+Enter` で新しいタブで開く。入力が空のときは最近のノートを出す（Down → Enter で直前のノートと往復できる）。
- コマンドパレット（コア機能）: `Cmd+P`。あいまい一致。最近使ったコマンドが上に出る（1.8.3 以降）。よく使うコマンドを固定できる。ホットキーの有無も表示される。
- 検索（コア機能。`Cmd+Shift+F`、左サイドバー）: 複数語は AND、`OR`、`( )` でグループ、先頭 `-` で除外、`"…"` で句、正規表現は `/…/`。演算子は `file:` `path:` `content:` `match-case:` `ignore-case:` `tag:` `line:` `block:` `section:` `task:` `task-todo:` `task-done:`。プロパティは `[プロパティ名:値]`。結果の並べ替え（名前、更新日時、作成日時）、「Explain search term」、結果のコピー。選択した文字を `Cmd+Shift+F` で検索できる。ノート内検索は `Cmd+F`、置換は `Cmd+Option+F`。
- 検索対象は、既定ではノートとキャンバスの本文。パスとファイル名は、`path:` / `file:` ならすべてのファイルが対象。

### 出典
- https://help.obsidian.md/workspace
- https://help.obsidian.md/ribbon
- https://help.obsidian.md/sidebar
- https://help.obsidian.md/tabs
- https://help.obsidian.md/plugins/file-explorer
- https://help.obsidian.md/plugins/quick-switcher
- https://help.obsidian.md/plugins/command-palette
- https://help.obsidian.md/plugins/search
- Find and replace ページ（`Cmd+F`、`Cmd+Option+F`）

### 確かめられなかった点
- 各パネルの幅・寸法・アニメーションなど視覚的な仕様（ヘルプには書かれていない）。
- 左サイドバーの既定の並び（ファイルエクスプローラ、検索、ブックマーク）の正確な順序と、新しい保管庫の初期レイアウト。
- ステータスバーの表示項目の詳細（Status bar ページは取得したが要点を確かめていない）。

---

## 6. 添付ファイル

### 事実
- 取り込み方: ノートへの貼り付け（クリップボードの画像など）、エディタへのドラッグ＆ドロップ、保管庫のフォルダへ直接保存。貼り付け・ドロップすると、既定の添付ファイルの置き場にファイルができ、ノートに埋め込みが入る。
- 置き場の設定（設定 → Files & Links →「Default location for new attachments」）: 保管庫の根、指定したフォルダ、ノートと同じフォルダ、ノートのあるフォルダの下のサブフォルダ（無ければ作る）。既定は保管庫の根。
- 対応する形式（Accepted file formats）: Markdown `.md`、Bases `.base`、キャンバス `.canvas`、画像 `.avif .bmp .gif .jpeg .jpg .png .svg .webp`、音声 `.flac .m4a .mp3 .ogg .wav .webm .3gp`、動画 `.mkv .mov .mp4 .ogv .webm`、PDF `.pdf`。音声・動画の再生は端末のコーデックに依存する。プラグインで形式を増やせる。設定「Show all file types」で未対応の拡張子のファイルも一覧やリンク候補に出せる。
- デスクトップではファイルをドラッグして埋め込む。モバイルでは添付のメニューから挿入する。

### 出典
- https://help.obsidian.md/attachments
- https://help.obsidian.md/file-formats
- Settings ページ（上の URL）

### 確かめられなかった点
- 貼り付けたときに付くファイル名の規則（公式ヘルプのどのページにも書かれていない。フォーラムなどの非公式情報では「Pasted image 日時」の形と言われるが、公式では未確認）。
- 同名ファイルがあるときの重複回避の命名。
- 貼り付けた画像の形式変換（たとえば HEIC・クリップボードの画像が何形式で保存されるか）。

---

## 7. Obsidian Publish

### 事実
- 公開するノートの選び方: コマンド「Publish: Publish changes…」で「Publish changes」ダイアログを開く。タブは NEW（未公開のノート）、CHANGED（公開後に変更があったノート）、UNCHANGED（公開済みで変更なし）。公開したいものにチェックを入れて「Publish」。
- 公開を取り消す: ダイアログの UNCHANGED で外したいノートを選んで Publish。保管庫のノートは消えない。
- 名前変更・削除したノートや画像をサイトから消すのは CHANGED の画面。安全のため、削除のチェックは自動では入らず、手で入れる。
- 「Add linked」: 選んだノートがリンクしている他のノートも加える。選んだノートが参照する画像などのメディアは、自動で選ばれる（リンク切れを防ぐため）。公開する前に、選択内容に出したくないものが入っていないか見直すようヘルプが注意している。除外設定は尊重される。
- `publish` プロパティ: `publish: true` はそのノートを新規・変更として自動で選ぶ。`publish: false` は一覧から外す。
- フォルダ単位の設定: 「Manage publish filters」（フィルタのアイコン）で、Included folders（自動で選ぶ）と Excluded folders（自動で除外）を決める。画像も含む。`publish: true` は除外フォルダより優先される。
- サイトのオプション（Change site options）:
  - General: サイト名、ホームページ（ファイル）、ロゴ、共同編集者、独自ドメイン、検索エンジンの巡回を禁止（`robots.txt`）。
  - Appearance: テーマ（Light / Dark / Adapt to System）、明暗の切り替えボタン。
  - Reading experience: Show hover preview（リンクのホバーでプレビュー）、Hide page title、Readable line length、Strict line breaks、Stack Pages（積み重ね表示）。
  - Components: Show navigation（ファイルエクスプローラ。順序の変更と項目の非表示ができる）、Show search bar、Show graph view（右サイドバー）、Show table of contents、Show backlinks。
  - Other: サイト全体のパスワード（複数設定可。ノート単位のパスワードは非対応）、Google Analytics のコード（独自ドメインのときだけ）。
- 公開サイトの機能の制約: 検索は基本的に平文のみ（優先はファイル名・別名・見出し名、その後に本文）。グラフはアプリのような絞り込み・並べ替えは使えず、色の調整は CSS で行う。コミュニティプラグインの対応は最小限（Dataview のようにコードブロックの描画が要るものは動かない）。検索結果の埋め込み（`query`）は非対応。
- ファイル上限: 1 ファイル 50 MB まで、サイトあたり 4 GB（Media files ページと Publish limitations ページの記載）。画像は `.svg` `.webp` `.png` を勧める。動画・音声は大量の掲載に最適化されていない。モバイルでは埋め込み PDF が読み込まれない、または最初のページだけのことがある。
- URL: 既定は `publish.obsidian.md/<サイトID>/<パス>`。`permalink` で短い URL にできる。ノートを動かしたあと、古い URL からの転送は、新しいノートに「旧パスの全体」を `aliases` に入れて行う（名前だけでは Publish では転送されない）。
- リンクプレビュー: `description`、`image` / `cover`。クローラにだけ見える（通常のブラウザは元のページを受け取る）。
- 検索エンジン向け: `/sitemap.xml` と `/rss.xml` が自動で作られる。
- 公開は Obsidian のサーバーに送られる。選んだノートだけが送られ、公開を取り消せばサーバーから消える。ホスティングは Cloudflare（サンフランシスコ）。既定では訪問者のデータは集めず、Cookie も使わない。
- 外観: `publish.css` / `publish.js`（保管庫の根に置く。`publish.js` は独自ドメインが必要）、ファビコン。

### 出典
- https://help.obsidian.md/publish
- https://help.obsidian.md/publish/publish
- https://help.obsidian.md/publish/sites
- https://help.obsidian.md/publish/customize
- https://help.obsidian.md/publish/permalinks
- https://help.obsidian.md/publish/media
- https://help.obsidian.md/publish/limitations
- https://help.obsidian.md/publish/security
- https://help.obsidian.md/publish/social-share
- https://help.obsidian.md/publish/seo
- https://help.obsidian.md/publish/setup

### 確かめられなかった点
- 公開していないノートへのリンクが、公開サイト上でどう見えるか、押したときどうなるか（公式ヘルプのどこにも書かれていない。書かれているのは「リンク先も公開しないとリンク切れが起こりうる」ことと「Add linked で選べる」ことだけ）。
- 公開サイトでの、まだ存在しないノート（未作成のリンク）の表示。
- 添付ファイルについて、画像単位で公開・非公開を個別に決める機構があるか。確かめた範囲では、画像は「公開するノートが参照していれば自動で選ばれる」「フォルダ単位の Included / Excluded で決める」のみで、画像ごとのプロパティ（フロントマター相当）は見つからなかった。
- 公開サイトのホバー・目次・グラフの見た目の詳細。
- 「Publish changes」ダイアログの画面そのものの見た目（ボタンの並び、各タブの件数表示など）。ヘルプの文章だけでは分からない。
- 公開サイトでのバックリンクの対象（公開していないノートからのリンクが出るのか）。

---

## 8. 既定のキーボードショートカット（Mac）

### 事実（公式ヘルプのどこかに書かれているものだけ）
- 編集（OS・エディタ基盤によるもので、変更不可）:
  - コピー `Cmd+C`、切り取り `Cmd+X`、貼り付け `Cmd+V`、書式なしで貼り付け `Cmd+Shift+V`、元に戻す `Cmd+Z`、やり直し `Cmd+Shift+Z`。
  - 選択なしの `Cmd+C` / `Cmd+X` で段落全体をコピー / 切り取り。
  - 太字 `Cmd+B`、斜体 `Cmd+I`。
  - 前の単語を削除 `Option+Backspace`、次の単語を削除 `Option+Delete`、行頭まで削除 `Cmd+Backspace`、行末まで削除 `Cmd+Delete`、行を削除 `Cmd+Shift+K`（選択なし）。
  - 移動: 単語 `Option+←/→`、行頭 / 行末 `Cmd+←/→`、ノートの先頭 / 末尾 `Cmd+↑/↓`、1 ページ `Fn+↑/↓`。
  - 選択の拡張: 単語 `Option+Shift+←/→`、行 `Cmd+Shift+←/→`、ノート端まで `Cmd+Shift+↑/↓`、ページ `Ctrl+Shift+↑/↓`。選択を狭める `Escape`。全選択 `Cmd+A`。
  - 改行 `Shift+Enter`（段落内の改行）、インデント `Tab` / アウトデント `Shift+Tab`（リスト項目）。
- コマンド（ホットキー。変更可）:
  - クイックスイッチャー `Cmd+O`、コマンドパレット `Cmd+P`、検索 `Cmd+Shift+F`、ノート内検索 `Cmd+F`、検索と置換 `Cmd+Option+F`。
  - 新規ノート `Cmd+N`、新規タブ `Cmd+T`、閲覧 ⇔ 編集の切り替え `Cmd+E`。
  - プロパティの追加 `Cmd+;`。リネーム `F2`。
  - タブ: 次 `Ctrl+Tab`、前 `Ctrl+Shift+Tab`、1〜8 番目 `Cmd+1`〜`8`、最後 `Cmd+9`、閉じたタブを開き直す `Cmd+Shift+T`。
  - 右クリック・修飾キー付きのクリック: `Cmd`＋リンクのクリックで新しいタブ。
  - プロパティ内の操作（フォーカス移動 `Tab` / `Shift+Tab` / ↑↓、`Option+↓` でエディタへ、`Cmd+Backspace` で削除、`Cmd+A` で全選択、`Esc` でプロパティにフォーカス）。
- ホットキーの変更・確認は、設定 → Hotkeys。コマンドパレットにも割り当て済みのホットキーが出る。

### 出典
- https://help.obsidian.md/editing-shortcuts
- https://help.obsidian.md/hotkeys
- https://help.obsidian.md/tabs
- https://help.obsidian.md/manage-notes
- https://help.obsidian.md/plugins/quick-switcher
- https://help.obsidian.md/plugins/command-palette
- https://help.obsidian.md/plugins/search
- https://help.obsidian.md/properties
- https://help.obsidian.md/edit-and-read

### 確かめられなかった点
- 「既定のショートカットの一覧」をまとめたページは、公式ヘルプには無い。上記は、ヘルプの各ページに散らばって書かれているものを集めたもの。
- よく使われるリンク挿入（`Cmd+K` のようなもの）、見出しレベルの変更、箇条書き・チェックリストの切り替え、取り消し線・ハイライト・コードの切り替え、折りたたみ（Fold more / Fold less）、デイリーノート、戻る・進むなどの既定のホットキー。ヘルプの上記ページには書かれておらず、確かめられていない。実機の設定 → Hotkeys で確かめる必要がある。

---

## 9. モバイル版の違い

### 事実
- 対応: iOS / iPadOS と Android（Android は 6.0 以上）。
- モバイルツールバー: ノートを編集しているとき、画面下（キーボードの上）にアイコンの列が出る。左右にスワイプして隠れた項目を出せる。設定 → Interface → 「Configure mobile toolbar」で並べ替え・追加・削除ができ、「Add a command…」で任意のコマンドも入れられる。ツールバーの「Toggle keyboard」で、ツールバーを閉じてナビゲーションバーに切り替える。
- ナビゲーションバー（編集していないときに下に出る）: 戻る・進む、中央の「＋」（ノートの作成と切り替え。クイックスイッチャーと同じ）、タブの数を示すアイコン（タブの一覧と新規）、最後の項目がリボン（メニュー）。モバイルにはリボンが無く、その操作はこのメニューから開く。
- サイドバー: 既定は折りたたまれている。左右のスワイプ、左の展開アイコン、コマンド「Toggle left / Toggle right」で開く。
- クイックアクション: 画面の上端から引き下げると 1 つのコマンドが実行される（既定はコマンドパレット。設定 → Interface → Configure mobile Quick Action で変更）。
- リボンメニューの短い押し / 長い押しは、設定で入れ替えられる。
- iOS 固有: ウィジェット（iOS / iPadOS 18 以降。Face ID でアプリのロックを要求する設定のときは使えない）、Quick Capture（Obsidian 1.14 以降・iOS 26 以降。保管庫を読み込まずにテキストを保存。録音と書き起こしの「Voice Capture」もあり、日本語を含む複数言語に対応）、ショートカット（Shortcuts アプリ。デイリーノートや指定ノートへの追記など）、共有シート（Obsidian 1.13.0 以降。Web ページなどから送る）、Siri、Spotlight。
- iCloud: macOS と iOS の間で保管庫を同期する方法として、公式の同期ガイドに載っている（iCloud Drive の「Obsidian」フォルダ内に保管庫を作る。macOS 15 以降は「ダウンロードを保持」を勧めている。Windows の iCloud は複製や破損の恐れがあるとの注意あり）。
- 一部の機能はモバイルに無い（ヘルプの各ページの `mobile:` 欄では、プロパティ・バックリンク・発信リンク・フォルダ操作のページが `mobile: false`）。ただしこれがモバイルで使えないことを意味するかは、ヘルプのこの欄だけでは確かめられていない。

### 出典
- https://help.obsidian.md/mobile
- https://help.obsidian.md/ios
- https://help.obsidian.md/android
- https://help.obsidian.md/sidebar
- https://help.obsidian.md/ribbon
- https://help.obsidian.md/workspace
- 同期ガイド（Sync your notes across devices ページ）

### 確かめられなかった点
- モバイルでのライブプレビューの挙動（タッチでの記号の出入り、長押しや選択の挙動）。
- モバイルのホバー表示（ホバーが無いため、ページプレビューがどう代替されるか）。
- モバイルツールバーの既定の項目の正確な一覧と順序。
- ヘルプの `mobile: false` が、モバイル版の機能の有無を表すのか、単に別の意味なのか。

---

## 全体として確かめられなかったこと
- 公式ヘルプは操作の説明が中心で、画面上の各要素の「いつ・どこが見えるか」の厳密な規則（特に 1 のライブプレビュー）は書かれていない。実機での観察が要る。
- 公式以外（フォーラム、個人のブログ）の情報は使っていない。
