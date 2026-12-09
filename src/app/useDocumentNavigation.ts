import { useLayoutEffect, useRef, useState } from "react";
import type { ViewMode } from "../document/useDocumentStore";
import { useDocumentStore } from "../document/useDocumentStore";
import { followDocumentLink } from "../document/documentActions";
import type { HeadingRef } from "../viewer/scanHeadings";
import type { ScrollAnchor } from "./DocumentPane";

export interface DocumentNavigation {
  /** 大纲里当前所在的小节序号；不在任何小节内时为 -1 */
  activeIndex: number;
  setActiveIndex(index: number): void;
  scrollRequest: ScrollAnchor | null;
  /** 发出一次滚动请求；处理完后调用 handledScroll */
  handledScroll(): void;
  /** 在视图模式与编辑模式之间切换 */
  toggleMode(): void;
  /** 点击大纲里的某个标题 */
  selectHeading(index: number): void;
  /** 点击了指向其他文档（或本文某个标题）的链接 */
  openDocumentLink(path: string, hash: string): Promise<void>;
}

/** 文档内的定位：大纲高亮、切换模式时保持位置、点击大纲与站内链接时跳转。 */
export function useDocumentNavigation(
  headings: readonly HeadingRef[],
  documentPath: string | null,
): DocumentNavigation {
  const [activeIndex, setActiveIndex] = useState(-1);
  const activeIndexRef = useRef(activeIndex);
  const [scrollRequest, setScrollRequest] = useState<ScrollAnchor | null>(null);

  useLayoutEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  // 换了文档：大纲高亮从头开始
  useLayoutEffect(() => {
    setActiveIndex(-1);
  }, [documentPath]);

  const toggleMode = (): void => {
    const document = useDocumentStore.getState();
    if (document.session.status !== "open") {
      return;
    }
    // 切换模式时对齐到当前所在的标题，避免总是跳回文档开头
    const heading = headings[activeIndexRef.current];
    setScrollRequest(heading === undefined ? { kind: "top" } : { kind: "heading", heading });
    const next: ViewMode = document.mode === "view" ? "edit" : "view";
    document.setMode(next);
  };

  const selectHeading = (index: number): void => {
    const heading = headings[index];
    if (heading === undefined) {
      return;
    }
    setActiveIndex(index);
    setScrollRequest({ kind: "heading", heading });
  };

  const openDocumentLink = async (path: string, hash: string): Promise<void> => {
    const result = await followDocumentLink({ path, hash });
    if (!result.opened) {
      return;
    }
    useDocumentStore.getState().setMode("view");
    if (result.anchor !== null) {
      setActiveIndex(result.headingIndex);
      setScrollRequest(result.anchor);
    }
  };

  return {
    activeIndex,
    setActiveIndex,
    scrollRequest,
    handledScroll: () => setScrollRequest(null),
    toggleMode,
    selectHeading,
    openDocumentLink,
  };
}
