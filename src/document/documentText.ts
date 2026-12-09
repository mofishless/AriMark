/** 磁盘上的原始文本与编辑器内部文本之间的转换。 */

export type LineEnding = "LF" | "CRLF";

export interface TextFormat {
  lineEnding: LineEnding;
  bom: boolean;
}

export interface DecodedText extends TextFormat {
  /** 换行已统一为 `\n`、BOM 已去除的文本 */
  text: string;
}

const BOM = "﻿";

/** 解码磁盘文本：去掉 BOM，换行统一为 `\n`，并记住原有的格式以便保存时还原。 */
export function decodeDocumentText(raw: string): DecodedText {
  const bom = raw.startsWith(BOM);
  const body = bom ? raw.slice(1) : raw;
  return {
    text: normalizeLineEndings(body),
    lineEnding: body.includes("\r\n") ? "CRLF" : "LF",
    bom,
  };
}

/** 把 `\r\n` 与单独的 `\r` 都统一为 `\n`。 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** 按指定格式还原磁盘文本。 */
export function encodeDocumentText(text: string, format: TextFormat): string {
  const body = format.lineEnding === "CRLF" ? text.replace(/\n/g, "\r\n") : text;
  return format.bom ? `${BOM}${body}` : body;
}
