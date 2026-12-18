// エディタの部品（CodeMirror 6）。同じ部品が二重に読み込まれると壊れるので、ここで 1 つに束ねる。
export * from '@codemirror/state'
export * from '@codemirror/view'
export {
  syntaxTree, syntaxHighlighting, HighlightStyle, indentUnit, ensureSyntaxTree, foldService,
} from '@codemirror/language'
export {
  history, historyKeymap, defaultKeymap, indentMore, indentLess, undo, redo,
  moveLineUp, moveLineDown, cursorLineUp, cursorLineDown, cursorDocEnd, cursorDocStart,
  insertNewlineAndIndent,
} from '@codemirror/commands'
export {
  markdown, markdownLanguage, markdownKeymap, insertNewlineContinueMarkup, deleteMarkupBackward,
} from '@codemirror/lang-markdown'
export {
  autocompletion, completionKeymap, startCompletion, closeCompletion, completionStatus, acceptCompletion,
} from '@codemirror/autocomplete'
export { search, searchKeymap, openSearchPanel, closeSearchPanel } from '@codemirror/search'
export { tags } from '@lezer/highlight'
