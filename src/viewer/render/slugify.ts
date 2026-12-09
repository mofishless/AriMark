/**
 * 把标题文本转换成锚点 id，做法与 GitHub 一致：
 * 转为小写、空白变成连字符、去掉除文字与数字以外的符号；中文等非拉丁文字原样保留。
 */
export function slugifyHeading(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}\p{M}\-_]/gu, "");
  return slug === "" ? "heading" : slug;
}
