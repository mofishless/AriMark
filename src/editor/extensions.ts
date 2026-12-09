import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { insertNewlineContinueMarkup, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { bracketMatching, indentOnInput, syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import type { Extension } from "@codemirror/state";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  keymap,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { currentLine } from "./navigation";

export interface EditorCallbacks {
  onChange(text: string): void;
  onCursorLineChange(line: number): void;
}

/**
 * 颜色全部使用 CSS 变量：切换浅色 / 深色主题时只需要改变量，不必重建编辑器。
 */
const highlightStyle = HighlightStyle.define([
  { tag: t.heading, color: "var(--cm-heading-mark)" },
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: "var(--cm-heading)", fontWeight: "600" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.monospace, color: "var(--cm-code)", fontFamily: "var(--font-mono)" },
  { tag: [t.link, t.url], color: "var(--cm-link)", textDecoration: "underline" },
  { tag: [t.quote], color: "var(--fg-muted)" },
  { tag: [t.list], color: "var(--cm-heading-mark)" },
  { tag: t.contentSeparator, color: "var(--border-strong)" },
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword], color: "var(--tok-keyword)" },
  { tag: [t.string, t.special(t.string), t.character, t.attributeValue], color: "var(--tok-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--tok-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--tok-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.variableName)], color: "var(--tok-function)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--tok-type)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--tok-attr)" },
  { tag: [t.meta, t.annotation, t.processingInstruction], color: "var(--tok-meta)" },
  { tag: [t.operator, t.punctuation, t.bracket, t.paren, t.brace, t.squareBracket, t.separator], color: "var(--tok-punct)" },
  { tag: t.invalid, color: "var(--danger-fg)" },
]);

const editorTheme = EditorView.theme({
  "&": { color: "var(--fg)", backgroundColor: "var(--bg-surface)", height: "100%", fontSize: "0.95rem" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.85", overflow: "auto" },
  ".cm-content": { padding: "1.5rem 0 40vh", caretColor: "var(--fg)" },
  ".cm-line": { padding: "0 2rem" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg)", borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--selection) !important",
  },
  ".cm-activeLine": { backgroundColor: "var(--bg-active-line)" },
  ".cm-matchingBracket": { backgroundColor: "var(--bg-active)", outline: "none" },
  ".cm-searchMatch": { backgroundColor: "var(--bg-search)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--bg-search-selected)" },
  ".cm-panels": { backgroundColor: "var(--bg-app)", color: "var(--fg)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-textfield": {
    backgroundColor: "var(--bg-surface)",
    color: "var(--fg)",
    border: "1px solid var(--border)",
    borderRadius: "4px",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--bg-surface)",
    color: "var(--fg)",
    border: "1px solid var(--border)",
    borderRadius: "4px",
  },
  ".cm-tooltip": { backgroundColor: "var(--bg-surface)", color: "var(--fg)", border: "1px solid var(--border)" },
});

/** 创建编辑器的全部扩展。回调通过 ref 读取，这样回调函数变化时不需要重建编辑器。 */
export function createEditorExtensions(callbacks: { current: EditorCallbacks }): Extension[] {
  return [
    EditorView.lineWrapping,
    history(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    markdown({ base: markdownLanguage, codeLanguages: languages }),
    syntaxHighlighting(highlightStyle),
    editorTheme,
    highlightActiveLine(),
    highlightSelectionMatches(),
    keymap.of([
      // 在列表项末尾按回车时自动续写列表标记；放在默认绑定之前才能取得优先
      { key: "Enter", run: insertNewlineContinueMarkup },
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      const { onChange, onCursorLineChange } = callbacks.current;
      if (update.docChanged) {
        onChange(update.state.doc.toString());
      }
      if (update.selectionSet) {
        onCursorLineChange(currentLine(update.state));
      }
    }),
  ];
}
