import { useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { defaultSettings, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH } from "../settings/settingsSchema";
import { useSettingsStore } from "../settings/useSettingsStore";

interface ResizablePanelProps {
  panel: "sidebar" | "outline";
  label: string;
  children: ReactNode;
}

// 两侧同时展开时为正文保留约三成窗口宽度，不覆盖保存的宽度。
function maxPanelWidth(): number {
  return Math.max(PANEL_MIN_WIDTH, Math.min(PANEL_MAX_WIDTH, Math.floor(window.innerWidth * 0.35)));
}

export function ResizablePanel({ panel, label, children }: ResizablePanelProps): JSX.Element {
  const key = `${panel}Width` as const;
  const width = useSettingsStore((state) => state[key]);
  const setPanelWidth = useSettingsStore((state) => state.setPanelWidth);
  const [maxWidth, setMaxWidth] = useState(maxPanelWidth);
  const drag = useRef<{ id: number; startX: number; width: number } | null>(null);
  const visibleWidth = Math.min(width, maxWidth);
  const Panel = panel === "sidebar" ? "aside" : "nav";
  const direction = panel === "sidebar" ? 1 : -1;

  useEffect(() => {
    const resize = () => setMaxWidth(maxPanelWidth());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function resizeTo(value: number): void {
    const next = Math.max(PANEL_MIN_WIDTH, Math.min(maxWidth, Math.round(value)));
    if (next !== width) setPanelWidth(key, next);
  }

  return (
    <Panel className={panel} aria-label={label} style={{ width: visibleWidth }}>
      <div className="panel-content">{children}</div>
      <div
        className="panel-divider"
        role="separator"
        tabIndex={0}
        aria-label={"调整" + label + "宽度"}
        aria-orientation="vertical"
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={maxWidth}
        aria-valuenow={visibleWidth}
        title="拖动调整宽度，双击恢复默认宽度"
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, startX: event.clientX, width: visibleWidth };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start && start.id === event.pointerId) {
            resizeTo(start.width + direction * (event.clientX - start.startX));
          }
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={() => resizeTo(defaultSettings[key])}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowLeft": resizeTo(visibleWidth - direction * 10); break;
            case "ArrowRight": resizeTo(visibleWidth + direction * 10); break;
            case "Home": resizeTo(PANEL_MIN_WIDTH); break;
            case "End": resizeTo(maxWidth); break;
            default: return;
          }
          event.preventDefault();
        }}
      />
    </Panel>
  );
}
