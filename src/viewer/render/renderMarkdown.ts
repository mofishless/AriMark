import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from "markdown-it";
import deflist from "markdown-it-deflist";
import footnote from "markdown-it-footnote";
import taskLists from "markdown-it-task-lists";
import type { RendererRule, StateCore, Token } from "markdown-it";
import { highlightCode } from "./highlight";
import { resolveUrl, toImageSource, type UrlTarget } from "./resolveUrl";
import { sanitizeHtml } from "./sanitize";
import { slugifyHeading } from "./slugify";
import { scanHeadings } from "../scanHeadings";

export interface RenderContext {
  /** 当前文档的绝对路径；相对链接与图片以它所在的目录为基准 */
  documentPath: string;
  /** 把本地文件的绝对路径转换成可以在页面中加载的 URL */
  toAssetUrl(path: string): string;
}

/**
 * 把 Markdown 渲染成净化过的 HTML 字符串。
 *
 * 管线：markdown-it（在这里就给标题分配 id、把链接与图片归类并改写）→ DOMPurify 净化。
 * 输出可以直接插入页面。
 */
export function renderMarkdown(markdown: string, context: RenderContext): string {
  return sanitizeHtml(markdownIt.render(markdown, { ...context }));
}

const HEADING_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6"];

function createMarkdownIt(): MarkdownItInstance {
  // 原始 HTML 不参与布局，也不能伪造应用生成的链接属性
  const md = new MarkdownIt({ html: false, linkify: true, highlight: highlightCode });
  // 覆盖之前先取出默认的图片规则：alt 与 title 由它根据子 token 生成
  const defaultImageRule = md.renderer.rules.image ?? renderImageWithoutAlt;
  md.use(footnote).use(deflist).use(taskLists, { enabled: true });
  md.core.ruler.push("heading_ids", assignHeadingIds);
  md.renderer.rules.image = createImageRule(defaultImageRule);
  md.renderer.rules.link_open = renderLink;
  return md;
}

/**
 * 给标题加上可以用作锚点的 id；同名标题依次加上 -1、-2 …（与 GitHub 的做法一致）。
 * 顶层标题直接采用大纲扫描器算出的 id，这样点击大纲与页内锚点链接会落到同一个元素；
 * 引用块、列表里的标题等扫描器不覆盖的情况，按同样的规则另行生成。
 * markdown-it 的 token 接口本身就是以修改的方式使用的，这里沿用它的惯例。
 */
function assignHeadingIds(state: StateCore): void {
  const scanned = new Map<number, string>(
    scanHeadings(state.src).map((ref) => [ref.line, ref.id] as const),
  );
  const taken = new Set(scanned.values());
  const { tokens } = state;
  for (let index = 0; index < tokens.length; index += 1) {
    const open = tokens[index];
    if (open === undefined || open.type !== "heading_open" || !HEADING_TAGS.includes(open.tag)) {
      continue;
    }
    const startLine = open.map === null ? undefined : open.map[0] + 1;
    const inline = tokens[index + 1];
    const id =
      (startLine === undefined ? undefined : scanned.get(startLine)) ??
      availableId(slugifyHeading(headingText(inline?.children ?? [])), taken);
    if (open.attrGet("id") === null) {
      open.attrSet("id", id);
    }
  }
}

/** 生成一个尚未被占用的 id：重名时依次尝试 -1、-2 … */
function availableId(base: string, taken: Set<string>): string {
  let candidate = base;
  for (let index = 1; taken.has(candidate); index += 1) {
    candidate = `${base}-${index}`;
  }
  taken.add(candidate);
  return candidate;
}

function headingText(children: readonly Token[]): string {
  return children
    .filter((child) => child.type === "text" || child.type === "code_inline")
    .map((child) => child.content)
    .join("");
}

// markdown-it 把 env 声明为 any；这里按未知值对待，并收窄成我们自己传入的上下文
function createImageRule(renderDefault: RendererRule): RendererRule {
  return (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token) {
      const context = contextOf(env);
      const target = resolveUrl(attributeText(token, "src"), context.documentPath);
      const source = toImageSource(target, context.toAssetUrl);
      token.attrSet("loading", "lazy");
      if (source === null) {
        dropAttribute(token, "src");
        token.attrSet("class", "image-unresolvable");
        token.attrSet("title", "这个地址的图片无法显示");
      } else {
        token.attrSet("src", source);
      }
    }
    return renderDefault(tokens, idx, options, env, self);
  };
}

/** 仅在 markdown-it 没有提供默认图片规则时作为兜底。 */
const renderImageWithoutAlt: RendererRule = (tokens, idx, options, _env, self) =>
  self.renderToken(tokens, idx, options);

const renderLink: RendererRule = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token) {
    applyLinkTarget(token, resolveUrl(attributeText(token, "href"), contextOf(env).documentPath));
  }
  return self.renderToken(tokens, idx, options);
};

function contextOf(env: unknown): RenderContext {
  if (typeof env !== "object" || env === null) {
    throw new Error("渲染 Markdown 需要提供渲染上下文");
  }
  return env as RenderContext;
}

/**
 * 站内链接的 `href` 只留一个安全占位，真正的跳转由视图层拦截点击完成。
 * 即使拦截失效，页面也不会被导航到别处。
 */
function applyLinkTarget(token: Token, target: UrlTarget): void {
  switch (target.kind) {
    case "external":
      token.attrSet("href", target.url);
      token.attrSet("rel", "noopener noreferrer");
      token.attrSet("data-link", "external");
      return;
    case "document":
      token.attrSet("href", "#");
      token.attrSet("data-link", "document");
      token.attrSet("data-path", target.path);
      token.attrSet("data-hash", target.hash);
      return;
    case "anchor":
      token.attrSet("href", "#");
      token.attrSet("data-link", "anchor");
      token.attrSet("data-hash", target.id);
      return;
    default:
      dropAttribute(token, "href");
      token.attrSet("data-link", "unsupported");
  }
}

/** 读取字符串类型的属性；属性值也可能是数字，这里统一按文本处理。 */
function attributeText(token: Token, name: string): string {
  const value = token.attrGet(name);
  return typeof value === "string" ? value : "";
}

function dropAttribute(token: Token, name: string): void {
  token.attrs = (token.attrs ?? []).filter(([attribute]) => attribute !== name);
}

// 放在渲染规则定义之后：规则是 const 声明，创建实例时必须已经初始化
const markdownIt = createMarkdownIt();
