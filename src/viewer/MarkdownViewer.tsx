import { useEffect, useMemo, useRef, type JSX, type MouseEvent } from "react";
import { useBridge } from "../platform/bridgeContext";
import { reportError } from "../shared/report";
import { scrollHeadingIntoView } from "./outline";
import type { ResolvedTheme } from "../app/useAppTheme";
import { previewDiagrams } from "./render/previewDiagrams";
import { renderMarkdown } from "./render/renderMarkdown";

export interface MarkdownViewerProps {
  theme?: ResolvedTheme;
  markdown: string;
  documentPath: string;
  /** 点击了指向其他 Markdown 文件的链接 */
  onOpenDocument(path: string, hash: string): void;
}

/** 视图模式：把 Markdown 渲染出来阅读。 */
export function MarkdownViewer({
  theme = "light",
  markdown,
  documentPath,
  onOpenDocument,
}: MarkdownViewerProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const bridge = useBridge();

  const html = useMemo(
    () => ({
      __html: renderMarkdown(markdown, {
        documentPath,
        toAssetUrl: (path) => bridge.toAssetUrl(path),
      }),
    }),
    [markdown, documentPath, bridge],
  );

  useEffect(() => {
    if (rootRef.current) return previewDiagrams(rootRef.current, theme);
  }, [html, theme]);

  const handleClick = (event: MouseEvent<HTMLElement>): void => {
    const anchor = findAnchor(event);
    if (anchor === null) {
      return;
    }
    // 页面内的所有链接点击都由这里接管，不使用浏览器的默认跳转
    event.preventDefault();
    activateAnchor(anchor);
  };

  const blockAuxClick = (event: MouseEvent<HTMLElement>): void => {
    if (findAnchor(event) !== null) {
      event.preventDefault();
    }
  };

  const activateAnchor = (anchor: HTMLAnchorElement): void => {
    const kind = anchor.dataset.link;
    if (kind === "external") {
      const url = anchor.getAttribute("href") ?? "";
      bridge.openExternal(url).catch((error: unknown) => reportError("打开外部链接失败", error));
      return;
    }
    if (kind === "document") {
      onOpenDocument(anchor.dataset.path ?? "", anchor.dataset.hash ?? "");
      return;
    }
    if (kind === "anchor") {
      scrollHeadingIntoView(rootRef.current, anchor.dataset.hash ?? "");
    }
  };

  return (
    <article
      ref={rootRef}
      className="markdown-body"
      onClick={handleClick}
      onAuxClick={blockAuxClick}
      dangerouslySetInnerHTML={html}
    />
  );
}

function findAnchor(event: MouseEvent<HTMLElement>): HTMLAnchorElement | null {
  const target = event.target;
  if (!(target instanceof Element)) {
    return null;
  }
  return target.closest("a");
}
