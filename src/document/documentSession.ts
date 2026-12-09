import { decodeDocumentText, type DecodedText, type LineEnding } from "./documentText";

/**
 * 文档会话的纯函数状态机。
 *
 * 它不执行任何 IO：读写文件由 `useDocumentStore` 负责，完成后把结果作为事件交回来。
 * 这样所有与竞态、冲突有关的规则都能在这里用单元测试固定下来。
 */

export type ExternalChange = "modified" | "deleted";
export type NoticeKind = "load-failed" | "save-failed" | "read-failed" | "info";
export type SessionStatus = "closed" | "loading" | "open";

export interface DocumentNotice {
  kind: NoticeKind;
  message: string;
}

export interface DocumentSession {
  /** 每次打开新文档递增；异步结果携带发起时的值，不一致即视为过期 */
  generation: number;
  status: SessionStatus;
  path: string | null;
  name: string | null;
  /** 基线：上次从磁盘加载、或上次保存成功时的文本 */
  savedText: string | null;
  /** 当前草稿；为 null 表示与基线一致 */
  draftText: string | null;
  lineEnding: LineEnding;
  bom: boolean;
  saving: boolean;
  /** 磁盘上发生了与本地修改冲突的变化 */
  externalChange: ExternalChange | null;
  /**
   * 基线对应的磁盘字节版本；null 表示磁盘上没有该文件，下次保存只允许创建。
   * 它是条件写入的预期版本，不参与界面展示。
   */
  diskRevision: string | null;
  /** 冲突横幅展示给用户时的磁盘版本；「保留我的修改」把它采纳为新的预期版本 */
  conflictRevision: string | null;
  modifiedAt: number | null;
  notice: DocumentNotice | null;
}

export const initialSession: DocumentSession = {
  generation: 0,
  status: "closed",
  path: null,
  name: null,
  savedText: null,
  draftText: null,
  lineEnding: "LF",
  bom: false,
  saving: false,
  externalChange: null,
  diskRevision: null,
  conflictRevision: null,
  modifiedAt: null,
  notice: null,
};

export type DocumentEvent =
  | { type: "load-started"; path: string; name: string }
  | {
      type: "load-succeeded";
      generation: number;
      path: string;
      name: string;
      rawText: string;
      modifiedAt: number;
      revision: string;
    }
  | { type: "load-failed"; generation: number; message: string }
  | { type: "edited"; text: string }
  | { type: "save-started"; generation: number }
  | {
      type: "save-succeeded";
      generation: number;
      savedText: string;
      modifiedAt: number;
      revision: string;
    }
  | { type: "save-failed"; generation: number; message: string }
  /** 保存被拒绝：磁盘版本与预期不符。先退出保存状态，再读取磁盘重新归类 */
  | { type: "save-conflict"; generation: number }
  | { type: "disk-content"; generation: number; rawText: string; revision: string }
  | { type: "disk-missing"; generation: number }
  | { type: "disk-unreadable"; generation: number; message: string }
  | { type: "reload-succeeded"; generation: number; rawText: string; modifiedAt: number; revision: string }
  | { type: "keep-mine" }
  | { type: "dismiss-notice" }
  | { type: "notify"; message: string }
  | { type: "close" };

/** 当前应该显示或编辑的文本：有草稿用草稿，否则用基线。 */
export function selectText(session: DocumentSession): string {
  return session.draftText ?? session.savedText ?? "";
}

/** 是否有未保存的修改。 */
export function selectIsDirty(session: DocumentSession): boolean {
  return session.draftText !== null;
}

/** 窗口标题中代表文件的部分；有未保存修改时带圆点。 */
export function selectFileLabel(session: DocumentSession): string {
  if (session.path === null || session.name === null) {
    return "";
  }
  return selectIsDirty(session) ? `${session.name} •` : session.name;
}

export function reduceDocument(state: DocumentSession, event: DocumentEvent): DocumentSession {
  switch (event.type) {
    case "load-started":
      return onLoadStarted(state, event.path, event.name);
    case "load-succeeded":
      return applyIfCurrent(state, event.generation, () =>
        openFromDisk(state, event.rawText, event.modifiedAt, event.path, event.name, event.revision),
      );
    case "load-failed":
      return applyIfCurrent(state, event.generation, () =>
        closedWithNotice(state, "load-failed", event.message),
      );
    case "edited":
      return onEdited(state, event.text);
    case "save-started":
      return applyIfOpen(state, event.generation, (current) => ({
        ...current,
        saving: true,
        notice: null,
      }));
    case "save-succeeded":
      return onSaveSucceeded(state, event.generation, event.savedText, event.modifiedAt, event.revision);
    case "save-failed":
      return applyIfOpen(state, event.generation, (current) => ({
        ...current,
        saving: false,
        notice: { kind: "save-failed", message: event.message },
      }));
    case "save-conflict":
      return applyIfOpen(state, event.generation, (current) =>
        current.saving ? { ...current, saving: false, externalChange: "modified" } : current,
      );
    case "disk-content":
      return onDiskContent(state, event.generation, event.rawText, event.revision);
    case "disk-missing":
      return applyIfOpen(state, event.generation, (current) =>
        current.saving
          ? current
          : { ...current, externalChange: "deleted", diskRevision: null, conflictRevision: null },
      );
    case "disk-unreadable":
      return applyIfOpen(state, event.generation, (current) => ({
        ...current,
        notice: { kind: "read-failed", message: event.message },
      }));
    case "reload-succeeded":
      return applyIfOpen(state, event.generation, (current) => ({
        ...openFromDisk(
          current,
          event.rawText,
          event.modifiedAt,
          current.path ?? "",
          current.name ?? "",
          event.revision,
        ),
        saving: false,
      }));
    case "keep-mine":
      return state.externalChange === null
        ? state
        : {
            ...state,
            externalChange: null,
            // 采纳用户确认过的冲突版本；磁盘再次变化仍会被条件写入拒绝
            diskRevision: state.conflictRevision ?? state.diskRevision,
            conflictRevision: null,
          };
    case "dismiss-notice":
      return state.notice === null ? state : { ...state, notice: null };
    case "notify":
      return { ...state, notice: { kind: "info", message: event.message } };
    case "close":
      // 代际也要递增，否则加载途中关闭文档时，迟到的加载结果会把它重新打开
      return { ...initialSession, generation: state.generation + 1 };
  }
}

function onLoadStarted(state: DocumentSession, path: string, name: string): DocumentSession {
  return { ...initialSession, generation: state.generation + 1, status: "loading", path, name };
}

function closedWithNotice(
  state: DocumentSession,
  kind: NoticeKind,
  message: string,
): DocumentSession {
  return { ...initialSession, generation: state.generation, notice: { kind, message } };
}

function openFromDisk(
  state: DocumentSession,
  rawText: string,
  modifiedAt: number,
  path: string,
  name: string,
  revision: string,
): DocumentSession {
  const decoded = decodeDocumentText(rawText);
  return {
    ...state,
    status: "open",
    path,
    name,
    savedText: decoded.text,
    draftText: null,
    lineEnding: decoded.lineEnding,
    bom: decoded.bom,
    externalChange: null,
    diskRevision: revision,
    conflictRevision: null,
    notice: null,
    modifiedAt,
  };
}

function onEdited(state: DocumentSession, text: string): DocumentSession {
  if (state.status !== "open") {
    return state;
  }
  const draftText = text === state.savedText ? null : text;
  return draftText === state.draftText ? state : { ...state, draftText };
}

function onSaveSucceeded(
  state: DocumentSession,
  generation: number,
  savedText: string,
  modifiedAt: number,
  revision: string,
): DocumentSession {
  return applyIfOpen(state, generation, (current) => {
    const displayedText = selectText(current);
    return {
      ...current,
      // 按新基线比较当前显示的内容，包括保存期间撤回到旧基线的情况
      savedText,
      draftText: displayedText === savedText ? null : displayedText,
      saving: false,
      externalChange: null,
      diskRevision: revision,
      conflictRevision: null,
      notice: null,
      modifiedAt,
    };
  });
}

function onDiskContent(
  state: DocumentSession,
  generation: number,
  rawText: string,
  revision: string,
): DocumentSession {
  return applyIfOpen(state, generation, (current) => {
    // 保存进行中时基线尚未更新，此时的磁盘内容不能用来判断，保存结束后会再检查一次
    if (current.saving) {
      return current;
    }
    // 版本相同：磁盘字节没有实质变化（多半是应用自己保存产生的事件）。
    // 如果之前标记过冲突或已删除，说明磁盘已经恢复，标记也应一并清除。
    if (revision === current.diskRevision) {
      return current.externalChange === null
        ? current
        : { ...current, externalChange: null, conflictRevision: null };
    }
    if (current.draftText !== null) {
      return { ...current, externalChange: "modified", conflictRevision: revision };
    }
    const decoded: DecodedText = decodeDocumentText(rawText);
    return {
      ...current,
      savedText: decoded.text,
      lineEnding: decoded.lineEnding,
      bom: decoded.bom,
      diskRevision: revision,
      externalChange: null,
      conflictRevision: null,
    };
  });
}

function isCurrent(state: DocumentSession, generation: number): boolean {
  return state.generation === generation;
}

function applyIfCurrent(
  state: DocumentSession,
  generation: number,
  update: () => DocumentSession,
): DocumentSession {
  return isCurrent(state, generation) ? update() : state;
}

function applyIfOpen(
  state: DocumentSession,
  generation: number,
  update: (current: DocumentSession) => DocumentSession,
): DocumentSession {
  if (state.status !== "open" || !isCurrent(state, generation)) {
    return state;
  }
  return update(state);
}
