import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** 光标所在的行，从 1 开始。 */
export function currentLine(state: EditorState): number {
  return state.doc.lineAt(state.selection.main.head).number;
}

/** 把指定的行滚动到编辑器可见区域的顶部（超出范围时取最接近的行）。 */
export function scrollToLine(view: EditorView, line: number): void {
  const target = Math.max(1, Math.min(line, view.state.doc.lines));
  const position = view.state.doc.line(target).from;
  // 光标一并移到这一行：大纲的高亮跟随光标，这样跳转后高亮的就是目标标题
  view.dispatch({
    selection: { anchor: position },
    effects: EditorView.scrollIntoView(position, { y: "start" }),
  });
}
