import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { currentLine } from "./navigation";

describe("currentLine", () => {
  it("返回光标所在的行号，从 1 开始", () => {
    const state = EditorState.create({
      doc: "a\nb\nc",
      extensions: markdown(),
      selection: { anchor: 3 },
    });
    expect(currentLine(state)).toBe(2);
  });

  it("光标在文档开头时为第 1 行", () => {
    const state = EditorState.create({ doc: "a\nb", extensions: markdown() });
    expect(currentLine(state)).toBe(1);
  });
});
