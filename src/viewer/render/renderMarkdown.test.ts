import { describe, expect, it } from "vitest";
import type { RenderContext } from "./renderMarkdown";
import { renderMarkdown } from "./renderMarkdown";

const DOC = "/notes/docs/a.md";
const context: RenderContext = {
  documentPath: DOC,
  toAssetUrl: (path) => `asset://${path}`,
};

function render(markdown: string): string {
  return renderMarkdown(markdown, context);
}

function firstTag(html: string, tagName: string): string {
  const match = new RegExp(`<${tagName}\\b[^>]*>`).exec(html);
  if (match === null) {
    throw new Error(`没有找到 <${tagName}>：${html}`);
  }
  return match[0];
}

describe("renderMarkdown：标题与正文", () => {
  it("标题带上可作锚点的 id，中文标题也可用；同名标题依次加序号", () => {
    const html = render("# 标题 一\n\n## 标题 一\n\n## 标题 一\n\n### 概述");
    expect(html).toContain('<h1 id="标题-一">');
    expect(html).toContain('<h2 id="标题-一-1">');
    expect(html).toContain('<h2 id="标题-一-2">');
    expect(html).toContain('<h3 id="概述">');
  });

  it("标题中的行内代码参与 id 的生成", () => {
    expect(render("## 使用 `pnpm dev`")).toContain('<h2 id="使用-pnpm-dev">');
  });

  it("支持表格、删除线、任务列表、脚注与定义列表", () => {
    const html = render(
      [
        "| a | b |",
        "| - | - |",
        "| 1 | ~~2~~ |",
        "",
        "- [x] done",
        "- [ ] todo",
        "",
        "Note[^1]",
        "",
        "[^1]: footnote",
        "",
        "Term",
        ": Definition",
      ].join("\n"),
    );
    expect(html).toContain("<table>");
    expect(html).toContain("<s>2</s>");
    const checkbox = firstTag(html, "input");
    expect(checkbox).toContain('type="checkbox"');
    // 阅读模式下复选框不可点击
    expect(checkbox).toContain("disabled");
    expect(html).toContain('class="footnote-ref"');
    expect(html).toContain("<dl>");
  });
});

describe("renderMarkdown：图片", () => {
  it("相对路径图片被改写为可加载的本地 URL，并解码文件名", () => {
    const tag = firstTag(render("![alt](../images/pic%20a.png)"), "img");
    expect(tag).toContain('src="asset:///notes/images/pic a.png"');
    expect(tag).toContain('alt="alt"');
  });

  it("https 图片原样加载", () => {
    expect(firstTag(render("![x](https://x.com/a.png)"), "img")).toContain('src="https://x.com/a.png"');
  });

  it("http 图片与不支持的协议被去掉 src", () => {
    for (const url of ["http://x.com/a.png", "ftp://x.com/a.png", "about:blank", "#anchor"]) {
      const tag = firstTag(render(`![x](${url})`), "img");
      expect(tag).not.toContain("src=");
      expect(tag).toContain('class="image-unresolvable"');
    }
  });

  it("markdown-it 自己就不会把 javascript:、file: 渲染成图片", () => {
    expect(render("![x](javascript:alert(1))")).not.toContain("<img");
    expect(render("![x](file:///etc/passwd)")).not.toContain("<img");
  });

  it("原始 HTML 图片作为源码显示，不会创建资源元素", () => {
    const html = render('<img src="images/diagram.png" alt="图示">');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("renderMarkdown：链接", () => {
  it("外部链接保留地址，并标记为外部链接", () => {
    const tag = firstTag(render("[x](https://example.com)"), "a");
    expect(tag).toContain('href="https://example.com"');
    expect(tag).toContain('rel="noopener noreferrer"');
    expect(tag).toContain('data-link="external"');
  });

  it("指向其他 Markdown 文件的相对链接：记录目标路径与锚点，href 只留占位", () => {
    const tag = firstTag(render("[b](sub/b.md#intro)"), "a");
    expect(tag).toContain('href="#"');
    expect(tag).toContain('data-link="document"');
    expect(tag).toContain('data-path="/notes/docs/sub/b.md"');
    expect(tag).toContain('data-hash="intro"');
  });

  it("页内锚点链接", () => {
    const tag = firstTag(render("[t](#%E6%A0%87%E9%A2%98)"), "a");
    expect(tag).toContain('data-link="anchor"');
    expect(tag).toContain('data-hash="标题"');
  });

  it("markdown-it 支持但本应用不处理的协议不可点击", () => {
    const tag = firstTag(render("[x](ftp://x.com/a)"), "a");
    expect(tag).not.toContain("href=");
    expect(tag).toContain('data-link="unsupported"');
  });

  it("markdown-it 自己就不会把 javascript: 渲染成链接", () => {
    expect(render("[x](javascript:alert(1))")).not.toContain("<a");
  });
});

describe("renderMarkdown：安全", () => {
  it("原始 HTML 中的脚本、事件属性、样式块不会生成可执行元素", () => {
    const html = render(
      [
        "<script>window.__xss = 1</script>",
        '<img src="asset://localhost/x.png" onerror="window.__xss = 1">',
        "<style>body { display: none }</style>",
        '<iframe src="https://evil.example"></iframe>',
        '<a href="javascript:alert(1)">x</a>',
        '<div onclick="alert(1)" onmouseover="alert(1)">text</div>',
      ].join("\n\n"),
    );
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(document.querySelector("script, style, iframe, [onerror], [onclick], [onmouseover]")).toBeNull();
    expect(document.querySelector("a[href^='javascript:']")).toBeNull();
    expect(document.body.textContent).toContain("text");
  });

  it("代码块中的 HTML 不会被执行", () => {
    const html = render("<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>\n\n    <script>alert(1)</script>\n");
    expect(html).not.toContain("<script>alert(1)</script>");
  });
});

describe("renderMarkdown：代码高亮", () => {
  it("认识的语言被高亮，并带上语言类名", () => {
    const html = render("~~~ts\nconst answer = 42;\n~~~");
    expect(html).toContain('class="language-ts"');
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("hljs-number");
  });

  it("不认识的语言只做转义", () => {
    const html = render("~~~nope\n<script>alert(1)</script>\n~~~");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});
