import type { ResolvedTheme } from "../../app/useAppTheme";

let diagramId = 0;

function isDiagram(code: HTMLElement): boolean {
  if (/^language-mermaid$/i.test(code.className)) return true;
  // 兼容没有标注语言的流程图，保留显式标为其他语言的代码示例。
  return !code.className && /^\s*(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\b/.test(code.textContent);
}

/** 源码始终留在文档中，只有图片成功加载后才隐藏它。 */
export function previewDiagrams(root: HTMLElement, theme: ResolvedTheme): () => void {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("pre > code")).filter(isDiagram);
  let cancelled = false;
  const figures: HTMLElement[] = [];

  async function render(): Promise<void> {
    const { default: mermaid } = await import("mermaid");
    if (cancelled) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      htmlLabels: false,
      theme: theme === "dark" ? "dark" : "default",
      flowchart: { useMaxWidth: false, wrappingWidth: 280, nodeSpacing: 28, padding: 10, minNodeWidth: 0 },
    });
    for (const code of blocks) {
      if (cancelled) return;
      const pre = code.parentElement;
      if (!pre) continue;
      try {
        const { svg } = await mermaid.render("arimark-diagram-" + ++diagramId, code.textContent);
        if (cancelled) return;
        // 作为独立图片显示，避免将图中的样式、链接等插入应用 DOM。
        const image = new Image();
        image.alt = "Mermaid 图表";
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        await image.decode();
        if (cancelled) return;
        // 大图最多缩小四分之一，再窄时在图内横向滚动。
        image.style.minWidth = Math.round(image.naturalWidth * 0.75) + "px";
        const figure = document.createElement("figure");
        figure.className = "diagram";
        figure.append(image);
        pre.before(figure);
        pre.hidden = true;
        figures.push(figure);
      } catch {
        // 语法错误只影响当前图，继续处理后面的代码块。
      }
    }
  }

  if (blocks.length) void render().catch(() => { /* 加载失败时保留源码 */ });
  return () => {
    cancelled = true;
    for (const figure of figures) figure.remove();
    for (const code of blocks) {
      if (code.parentElement) code.parentElement.hidden = false;
    }
  };
}
