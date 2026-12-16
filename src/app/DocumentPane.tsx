import { useEffect, useLayoutEffect, useRef, type JSX } from "react";
import type { ResolvedTheme } from "./useAppTheme";
import { MarkdownEditor, type MarkdownEditorHandle } from "../editor/MarkdownEditor";
import type { ViewMode } from "../document/useDocumentStore";
import {
  findHeadingIndexAbove,
  findHeadingIndexAtLine,
  measureHeadingOffsets,
  scrollHeadingIntoView,
} from "../viewer/outline";
import type { HeadingRef } from "../viewer/scanHeadings";
import { MarkdownViewer } from "../viewer/MarkdownViewer";

/** 希望滚动到的位置：文档开头，或某个标题。 */
export type ScrollAnchor = { kind: "top" } | { kind: "heading"; heading: HeadingRef };

export interface DocumentPaneProps {
  theme: ResolvedTheme;
  text: string;
  documentPath: string;
  mode: ViewMode;
  headings: readonly HeadingRef[];
  /** 请求滚动到的位置（切换模式、点击大纲或锚点链接时由上层发出）；处理完后调用 onScrollHandled */
  scrollRequest: ScrollAnchor | null;
  onScrollHandled(): void;
  /** 大纲里当前所在的小节序号发生了变化 */
  onActiveIndexChange(index: number): void;
  onEdit(text: string): void;
  onOpenDocument(path: string, hash: string): void;
}

/** 视口顶部往下这么多像素以内的标题算作「当前所在」。 */
const ACTIVE_HEADING_OFFSET = 24;

/** 文档主体：在视图模式与编辑模式之间切换，并负责滚动定位与大纲高亮。 */
export function DocumentPane({
  theme,
  text,
  documentPath,
  mode,
  headings,
  scrollRequest,
  onScrollHandled,
  onActiveIndexChange,
  onEdit,
  onOpenDocument,
}: DocumentPaneProps): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const frameRef = useRef<number | null>(null);
  const headingsRef = useRef(headings);
  const activeIndexChangeRef = useRef(onActiveIndexChange);

  useLayoutEffect(() => {
    headingsRef.current = headings;
    activeIndexChangeRef.current = onActiveIndexChange;
  });

  // 换了文档：从开头读起
  useLayoutEffect(() => {
    if (scrollRef.current !== null) {
      scrollRef.current.scrollTop = 0;
    }
  }, [documentPath]);

  useLayoutEffect(() => {
    if (scrollRequest === null) {
      return;
    }
    onScrollHandled();
    if (scrollRequest.kind === "top") {
      if (mode === "view") {
        if (scrollRef.current !== null) {
          scrollRef.current.scrollTop = 0;
        }
      } else {
        editorRef.current?.scrollToLine(1);
      }
      return;
    }
    const { heading } = scrollRequest;
    if (mode === "view") {
      scrollHeadingIntoView(scrollRef.current, heading.id);
    } else {
      editorRef.current?.scrollToLine(heading.line);
    }
  }, [scrollRequest, mode]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
      }
    },
    [],
  );

  const handleScroll = (): void => {
    if (frameRef.current !== null) {
      return;
    }
    // 每帧最多计算一次
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const container = scrollRef.current;
      if (container === null) {
        return;
      }
      const current = headingsRef.current;
      const offsets = measureHeadingOffsets(container, current);
      activeIndexChangeRef.current(
        findHeadingIndexAbove(current, offsets, container.scrollTop + ACTIVE_HEADING_OFFSET),
      );
    });
  };

  if (mode === "edit") {
    return (
      <MarkdownEditor
        ref={editorRef}
        value={text}
        onChange={onEdit}
        onCursorLineChange={(line) =>
          onActiveIndexChange(findHeadingIndexAtLine(headingsRef.current, line))
        }
      />
    );
  }

  return (
    <div className="pane-scroll" ref={scrollRef} onScroll={handleScroll} data-testid="viewer-scroll">
      <MarkdownViewer theme={theme} markdown={text} documentPath={documentPath} onOpenDocument={onOpenDocument} />
    </div>
  );
}
