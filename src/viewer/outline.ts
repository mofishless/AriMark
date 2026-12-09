import type { HeadingRef } from "./scanHeadings";

const HEADING_SELECTOR = "h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]";

/** 把指定 id 的标题滚动到可见区域顶部；找不到时不做任何事。 */
export function scrollHeadingIntoView(root: HTMLElement | null, id: string): void {
  findHeadingElement(root, id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** 各标题相对于滚动容器内容顶部的位置，与 `headings` 一一对应。 */
export function measureHeadingOffsets(
  container: HTMLElement,
  headings: readonly HeadingRef[],
): number[] {
  const containerTop = container.getBoundingClientRect().top - container.scrollTop;
  return headings.map((heading) => {
    const element = findHeadingElement(container, heading.id);
    return element === null ? Number.MAX_VALUE : element.getBoundingClientRect().top - containerTop;
  });
}

/**
 * 阅读位置 `scrollTop` 之上最近的那个标题，用于在视图模式下高亮大纲里当前所在的小节；
 * 没有任何标题在上方时返回 -1。`offsets` 与 `headings` 一一对应。
 */
export function findHeadingIndexAbove(
  headings: readonly HeadingRef[],
  offsets: readonly number[],
  scrollTop: number,
): number {
  let index = -1;
  offsets.forEach((offset, order) => {
    if (order < headings.length && offset <= scrollTop) {
      index = order;
    }
  });
  return index;
}

/** `line` 处或其上方最近的标题，用于在编辑模式下高亮当前小节；没有则返回 -1。 */
export function findHeadingIndexAtLine(headings: readonly HeadingRef[], line: number): number {
  let index = -1;
  headings.forEach((heading, order) => {
    if (heading.line <= line) {
      index = order;
    }
  });
  return index;
}

function findHeadingElement(root: HTMLElement | null, id: string): HTMLElement | null {
  if (root === null) {
    return null;
  }
  const wanted = id.toLowerCase();
  return (
    Array.from(root.querySelectorAll<HTMLElement>(HEADING_SELECTOR)).find(
      (element) => element.id.toLowerCase() === wanted,
    ) ?? null
  );
}
