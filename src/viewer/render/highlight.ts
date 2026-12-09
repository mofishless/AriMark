import hljs from "highlight.js/lib/common";

/**
 * 代码块高亮。
 * 认识的语言用 highlight.js（common 子集）着色；不认识的语言返回空字符串，
 * 按照 markdown-it 的约定，由它自己对代码做转义。不做语言自动猜测。
 */
export function highlightCode(code: string, language: string): string {
  const alias = language.trim().toLowerCase();
  if (alias === "" || hljs.getLanguage(alias) === undefined) {
    return "";
  }
  return hljs.highlight(code, { language: alias, ignoreIllegals: true }).value;
}
