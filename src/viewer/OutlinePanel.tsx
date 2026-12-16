import type { JSX } from "react";
import { ResizablePanel } from "../shared/ResizablePanel";
import type { HeadingRef } from "../viewer/scanHeadings";

export interface OutlinePanelProps {
  headings: readonly HeadingRef[];
  /** 当前所在小节的序号；不在任何小节内时为 -1 */
  activeIndex: number;
  onSelect(index: number): void;
}

/** 大纲面板：列出标题层级，点击跳转到对应位置。 */
export function OutlinePanel({ headings, activeIndex, onSelect }: OutlinePanelProps): JSX.Element {
  return (
    <ResizablePanel panel="outline" label="大纲">
      <div className="outline-title">大纲</div>
      {headings.length === 0 ? (
        <p className="outline-empty">这篇文档没有标题</p>
      ) : (
        <ul className="outline-list">
          {headings.map((heading, index) => {
            const isActive = index === activeIndex;
            return (
              <li key={`${heading.line}-${heading.id}`}>
                <button
                  type="button"
                  className={isActive ? "outline-item is-active" : "outline-item"}
                  aria-current={isActive ? "location" : undefined}
                  style={{ paddingLeft: 8 + (heading.level - 1) * 12 }}
                  title={heading.text}
                  onClick={() => onSelect(index)}
                >
                  {heading.text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </ResizablePanel>
  );
}
