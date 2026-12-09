import DOMPurify from "dompurify";

/**
 * DOMPurify 默认只放行少数几种 URL 协议；这里额外放行 Tauri 的 `asset:` 协议，
 * macOS 上本地图片正是通过它加载的（Windows 上是 `http://asset.localhost`，本来就属于 http）。
 */
const ALLOWED_URI_REGEXP =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|asset):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

const FORBID_TAGS = ["style", "form", "iframe", "frame", "object", "embed", "link", "meta", "base"];

// 任务列表的复选框只用于展示：阅读模式下点击不应该改变它的状态
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "INPUT" && node.getAttribute("type") === "checkbox") {
    node.setAttribute("disabled", "");
  }
});

/**
 * 净化 Markdown 渲染出的 HTML。
 * Markdown 文件可能来自任何地方，原始 HTML 与链接属性一律视为不可信输入。
 */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP, FORBID_TAGS });
}
