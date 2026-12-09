import { describe, expect, it } from "vitest";
import { decodeDocumentText, encodeDocumentText } from "./documentText";

describe("decodeDocumentText", () => {
  it("LF 文本原样保留", () => {
    expect(decodeDocumentText("a\nb")).toEqual({ text: "a\nb", lineEnding: "LF", bom: false });
  });

  it("CRLF 统一为 LF 并记录风格", () => {
    expect(decodeDocumentText("a\r\nb\r\n")).toEqual({
      text: "a\nb\n",
      lineEnding: "CRLF",
      bom: false,
    });
  });

  it("去掉 BOM 并记录", () => {
    expect(decodeDocumentText("﻿#a")).toEqual({ text: "#a", lineEnding: "LF", bom: true });
  });

  it("单独的回车也统一为换行", () => {
    expect(decodeDocumentText("a\rb").text).toBe("a\nb");
  });

  it("空文本", () => {
    expect(decodeDocumentText("")).toEqual({ text: "", lineEnding: "LF", bom: false });
  });
});

describe("encodeDocumentText", () => {
  it("按 LF 写出", () => {
    expect(encodeDocumentText("a\nb", { lineEnding: "LF", bom: false })).toBe("a\nb");
  });

  it("还原 CRLF 与 BOM", () => {
    expect(encodeDocumentText("a\nb\n", { lineEnding: "CRLF", bom: true })).toBe("﻿a\r\nb\r\n");
  });
});

describe("decode 与 encode 互为逆操作", () => {
  it.each(["a\r\nb\r\n", "﻿# 标题\r\n", "plain\n", ""])("“%j”往返后不变", (raw) => {
    const decoded = decodeDocumentText(raw);
    expect(encodeDocumentText(decoded.text, decoded)).toBe(raw);
  });
});
