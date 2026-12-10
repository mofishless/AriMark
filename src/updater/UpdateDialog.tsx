import { useMemo, type JSX, type KeyboardEvent, type MouseEvent } from "react";
import { useDocumentStore } from "../document/useDocumentStore";
import { useBridge } from "../platform/bridgeContext";
import { TextButton } from "../shared/IconButton";
import { reportError } from "../shared/report";
import { useSettingsStore } from "../settings/useSettingsStore";
import { renderMarkdown } from "../viewer/render/renderMarkdown";
import { RELEASES_URL } from "./releaseSource";
import { percentOf, useUpdateStore, type UpdateSnapshot } from "./useUpdateStore";

/** 更新说明按 Markdown 渲染。它不属于任何本地目录，相对地址在这里没有意义 */
const NOTES_CONTEXT = { documentPath: "/发布说明.md", toAssetUrl: () => "" };

/** 软件更新对话框：由工具栏的「检查更新」打开，展示检查、下载与安装的进展。 */
export function UpdateDialog(): JSX.Element | null {
  const open = useUpdateStore((state) => state.dialogOpen);
  const confirmingSave = useDocumentStore((state) => state.pendingDecision !== null);
  return open && !confirmingSave ? <UpdateDialogContent /> : null;
}

function UpdateDialogContent(): JSX.Element {
  const state = useUpdateStore();
  const bridge = useBridge();
  const autoCheckUpdates = useSettingsStore((settings) => settings.autoCheckUpdates);
  const notes = useMemo(
    () => (state.update === null ? "" : renderMarkdown(state.update.notes, NOTES_CONTEXT)),
    [state.update],
  );
  // 检查失败时留下的是上一次的版本信息，不应该再拿出来展示
  const showUpdate = state.update !== null && state.failedStep !== "check";
  const percent = state.progress === null ? null : percentOf(state.progress);

  const close = (): void => {
    if (useUpdateStore.getState().status !== "installing") {
      useUpdateStore.getState().closeDialog();
    }
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  };
  const openExternal = (url: string): void => {
    bridge.openExternal(url).catch((error: unknown) => reportError("打开链接失败", error));
  };
  // 发布说明里的链接一律交给系统浏览器，页内锚点与其他地址不做处理
  const handleNotesClick = (event: MouseEvent<HTMLElement>): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const anchor = target.closest("a");
    if (anchor === null) {
      return;
    }
    event.preventDefault();
    const href = anchor.getAttribute("href");
    if (anchor.dataset.link === "external" && href !== null) {
      openExternal(href);
    }
  };
  const actions = dialogActions(state, close, () => openExternal(RELEASES_URL));

  return (
    <div className="dialog-backdrop" onKeyDown={handleKeyDown}>
      <div
        className="dialog update-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-dialog-title"
      >
        <h2 className="dialog-title" id="update-dialog-title">
          软件更新
        </h2>

        {showUpdate && state.update !== null && (
          <>
            <p className="update-summary">
              发现新版本 <strong>{state.update.version}</strong>
              {state.currentVersion === null ? "" : "（当前 " + state.currentVersion + "）"}
            </p>
            {notes !== "" && (
              <div
                className="update-notes markdown-body"
                onClick={handleNotesClick}
                dangerouslySetInnerHTML={{ __html: notes }}
              />
            )}
          </>
        )}

        <StatusMessage state={state} percent={percent} browser={bridge.kind === "browser"} />

        {state.status !== "unsupported" && (
          <label className="update-preference">
            <input
              type="checkbox"
              checked={autoCheckUpdates}
              onChange={(event) =>
                useSettingsStore.getState().setAutoCheckUpdates(event.target.checked)
              }
            />
            启动时自动检查并下载更新
          </label>
        )}

        {actions !== null && <div className="dialog-actions">{actions}</div>}
      </div>
    </div>
  );
}

/** 随状态变化的那一句话：正在做什么，或者哪里出了错 */
function StatusMessage({
  state,
  percent,
  browser,
}: {
  state: UpdateSnapshot;
  percent: number | null;
  browser: boolean;
}): JSX.Element | null {
  switch (state.status) {
    case "checking":
      return (
        <p className="dialog-message" role="status">
          正在检查更新…
        </p>
      );
    case "up-to-date":
      return (
        <p className="dialog-message">
          {state.currentVersion === null ? "已是最新版本。" : "已是最新版本 " + state.currentVersion + "。"}
        </p>
      );
    case "unsupported":
      return (
        <p className="dialog-message">
          {browser ? "当前在浏览器预览中运行，无法自动更新。" : "此安装版本不支持应用内更新。"}
          可以到发布页面下载最新版本。
        </p>
      );
    case "downloading":
      return (
        <div className="update-progress">
          <progress max={100} value={percent ?? undefined} aria-label="下载进度" />
          <span className="update-progress-text">
            {percent === null ? "正在下载更新…" : "正在下载更新… " + percent + "%"}
          </span>
        </div>
      );
    case "downloaded":
      return <p className="dialog-message">安装完成后会重新启动应用。</p>;
    case "installing":
      return (
        <p className="dialog-message" role="status">
          正在安装更新，应用即将重新启动…
        </p>
      );
    case "failed":
      return (
        <p className="dialog-message update-error" role="alert">
          {state.error}
        </p>
      );
    default:
      return null;
  }
}

/** 每个状态下提供的操作；安装进行中不提供按钮 */
function dialogActions(
  state: UpdateSnapshot,
  close: () => void,
  openReleases: () => void,
): JSX.Element | null {
  const { check, download, install, retry } = useUpdateStore.getState();
  switch (state.status) {
    case "up-to-date":
      return (
        <>
          <TextButton onClick={() => void check()}>重新检查</TextButton>
          <TextButton autoFocus onClick={close}>
            关闭
          </TextButton>
        </>
      );
    case "unsupported":
      return (
        <>
          <TextButton autoFocus variant="primary" onClick={openReleases}>
            打开发布页面
          </TextButton>
          <TextButton onClick={close}>关闭</TextButton>
        </>
      );
    case "available":
      return (
        <>
          <TextButton onClick={close}>关闭</TextButton>
          <TextButton autoFocus variant="primary" onClick={() => void download()}>
            下载更新
          </TextButton>
        </>
      );
    case "checking":
    case "downloading":
      return (
        <TextButton autoFocus onClick={close}>
          关闭
        </TextButton>
      );
    case "downloaded":
      return (
        <>
          <TextButton onClick={close}>稍后</TextButton>
          <TextButton autoFocus variant="primary" onClick={() => void install()}>
            安装并重启
          </TextButton>
        </>
      );
    case "failed":
      return (
        <>
          <TextButton onClick={close}>关闭</TextButton>
          <TextButton autoFocus variant="primary" onClick={() => void retry()}>
            重试
          </TextButton>
        </>
      );
    default:
      return null;
  }
}
