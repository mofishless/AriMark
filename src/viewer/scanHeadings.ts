import { slugifyHeading } from "./render/slugify";

export interface HeadingRef {
  /** 与渲染结果中标题元素的 id 一致 */
  id: string;
  /** 去掉行内 Markdown 标记后的标题文字 */
  text: string;
  /** 1–6 */
  level: number;
  /** 所在的行，从 1 开始 */
  line: number;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/;
const CLOSING_HASHES = /[ \t]+#+[ \t]*$/;

interface Fence {
  char: string;
  length: number;
}

/**
 * 扫描 Markdown 文本顶层的 ATX 标题（`# 标题`），跳过代码块。
 *
 * 视图模式的大纲、编辑模式的大纲、页内锚点共用这一份结果，
 * 所以无论处于哪种模式，点击大纲或锚点链接都能落到正确的位置。
 * Setext 风格的标题与引用块、列表里的标题不在扫描范围内。
 */
export function scanHeadings(markdown: string): HeadingRef[] {
  const headings: HeadingRef[] = [];
  const used = new Map<string, number>();
  let fence: Fence | null = null;

  markdown.split("\n").forEach((line, index) => {
    const fenceMatch = FENCE.exec(line);
    if (fence !== null) {
      if (fenceMatch !== null && closesFence(fenceMatch, fence)) {
        fence = null;
      }
      return;
    }
    if (fenceMatch !== null && opensFence(fenceMatch)) {
      fence = { char: fenceMatch[1]?.[0] ?? "`", length: fenceMatch[1]?.length ?? 3 };
      return;
    }
    const heading = ATX_HEADING.exec(line);
    if (heading === null) {
      return;
    }
    const rawText = (heading[2] ?? "").replace(CLOSING_HASHES, "").trim();
    const text = cleanInline(rawText);
    headings.push({
      // id 与显示文字来自同一份清理后的文本，所以 `## [链接](url)` 的 id 是「链接」
      id: uniqueId(slugifyHeading(text), used),
      text: text === "" ? "(无标题)" : text,
      level: heading[1]?.length ?? 1,
      line: index + 1,
    });
  });
  return headings;
}

/** 按出现顺序给重名的 id 加上 -1、-2 …，并把用过的 id 记录下来。 */
export function uniqueId(base: string, used: Map<string, number>): string {
  const seen = used.get(base) ?? 0;
  used.set(base, seen + 1);
  return seen === 0 ? base : `${base}-${seen}`;
}

/** 反引号围栏的说明文字里不能再有反引号，否则它只是一段行内代码。 */
function opensFence(match: RegExpExecArray): boolean {
  const marker = match[1] ?? "";
  return !(marker.startsWith("`") && (match[2] ?? "").includes("`"));
}

function closesFence(match: RegExpExecArray, fence: Fence): boolean {
  const marker = match[1] ?? "";
  return marker.startsWith(fence.char) && marker.length >= fence.length;
}

/** 去掉标题里的行内 Markdown 标记，得到用于显示的文字。 */
function cleanInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/[*_~`]+/g, "")
    .trim();
}
