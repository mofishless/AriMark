import { isMarkdownPath, parentDir, resolveRelativePath, splitUrl } from "../../shared/paths";

/**
 * Markdown 中一个 URL 的归宿。
 * 在内容进入净化器之前就把 URL 归类，后面只处理这几种明确的类型。
 */
export type UrlTarget =
  /** 交给系统浏览器或邮件客户端 */
  | { kind: "external"; url: string }
  /** 当前文档旁边的本地文件（主要用于图片） */
  | { kind: "asset"; path: string }
  /** 指向另一个 Markdown 文件，在应用内打开 */
  | { kind: "document"; path: string; hash: string }
  /** 当前文档内的标题 */
  | { kind: "anchor"; id: string }
  /** 不支持的地址（javascript:、file: 等），不生成可点击的链接 */
  | { kind: "unsupported" };

const URI_SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;
const EXTERNAL_SCHEMES = ["http", "https", "mailto", "tel"];

/** 解析 Markdown 里的一个 URL。`documentPath` 是当前文档的绝对路径，相对地址以它所在的目录为基准。 */
export function resolveUrl(url: string, documentPath: string): UrlTarget {
  const trimmed = url.trim();
  const scheme = URI_SCHEME.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme !== undefined) {
    return EXTERNAL_SCHEMES.includes(scheme)
      ? { kind: "external", url: trimmed }
      : { kind: "unsupported" };
  }
  if (trimmed.startsWith("//")) {
    return { kind: "external", url: `https:${trimmed}` };
  }
  const { path, hash } = splitUrl(trimmed);
  if (path === "") {
    return { kind: "anchor", id: decodeHash(hash) };
  }
  const resolved = resolveRelativePath(parentDir(documentPath), path);
  return isMarkdownPath(resolved)
    ? { kind: "document", path: resolved, hash: decodeHash(hash) }
    : { kind: "asset", path: resolved };
}

/** 图片地址转换成可以在页面中加载的 URL；不能加载的返回 null。 */
export function toImageSource(
  target: UrlTarget,
  toAssetUrl: (path: string) => string,
): string | null {
  if (target.kind === "asset") {
    return toAssetUrl(target.path);
  }
  if (target.kind === "external" && /^https:\/\//i.test(target.url)) {
    return target.url;
  }
  return null;
}

function decodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash);
  } catch {
    return hash;
  }
}
