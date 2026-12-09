import { create } from "zustand";
import type { FileChangeEvent } from "../platform/bridge";
import { getBridge } from "../platform/runtime";
import { useSettingsStore } from "../settings/useSettingsStore";
import { getCommandErrorCode, toUserMessage } from "../shared/errors";
import { baseName, isPathInside, isSamePath } from "../shared/paths";
import { useWorkspaceStore } from "../workspace/useWorkspaceStore";
import { encodeDocumentText } from "./documentText";
import {
  initialSession,
  reduceDocument,
  selectIsDirty,
  type DocumentEvent,
  type DocumentSession,
} from "./documentSession";
import { computeWatches } from "./watches";

export type ViewMode = "view" | "edit";
export type UnsavedDecision = "save" | "discard" | "cancel";

/** 保存会连续产生多条文件事件，防抖之后再检查磁盘 */
const RECHECK_DEBOUNCE_MS = 150;
/** 读取失败后的重试间隔与次数 */
const RETRY_DELAY_MS = 120;
const MAX_RETRIES = 2;

export interface DocumentState {
  session: DocumentSession;
  mode: ViewMode;
  /** 非 null 表示正在等待用户决定如何处理未保存的修改 */
  pendingDecision: { resolve: (decision: UnsavedDecision) => void } | null;

  edit(text: string): void;
  setMode(mode: ViewMode): void;
  toggleMode(): void;
  notify(message: string): void;
  dismissNotice(): void;

  openPath(path: string): Promise<void>;
  /** 用户拖入的路径：文件夹打开为工作区，Markdown 文件作为文档打开 */
  openPaths(paths: readonly string[]): Promise<void>;
  /** 返回是否保存成功（没有需要保存的内容时也返回 true） */
  save(): Promise<boolean>;
  /** 冲突横幅上的「重新加载」：放弃本地修改，采用磁盘内容 */
  reload(): Promise<void>;
  /** 冲突横幅上的「保留我的修改」 */
  keepMine(): void;
  closeDocument(): Promise<void>;
  /** 窗口请求关闭时调用；返回 true 表示可以关闭 */
  confirmClose(): Promise<boolean>;
  resolveDecision(decision: UnsavedDecision): void;

  /** 文件系统事件的入口：判断该事件与当前文档、工作区是否有关 */
  handleFileChange(event: FileChangeEvent): void;
  /** 仅供测试：清空状态并取消未完成的任务 */
  reset(): void;
}

export function createDocumentStore() {
  let inflightSave: Promise<boolean> | null = null;
  let recheckTimer: ReturnType<typeof setTimeout> | null = null;
  let recheckRunning = false;
  let recheckQueued = false;

  const clearRecheckTimer = (): void => {
    if (recheckTimer !== null) {
      clearTimeout(recheckTimer);
      recheckTimer = null;
    }
  };

  const useDocument = create<DocumentState>()((set, get) => {
    const dispatch = (event: DocumentEvent): void => {
      set((state) => ({ session: reduceDocument(state.session, event) }));
    };
    const currentSession = (): DocumentSession => get().session;

    /** 有未保存的修改时先询问用户；返回 true 表示可以继续。 */
    async function confirmLeaving(): Promise<boolean> {
      const { generation } = currentSession();
      const writing = inflightSave;
      // 旧基线上看似干净的内容，在写盘完成后可能会成为新草稿。
      if (writing !== null) {
        await writing;
      }
      // 异步期间如果文档已切换，或已有打开／关闭操作在等待确认，则不再执行本次操作。
      if (currentSession().generation !== generation || get().pendingDecision !== null) {
        return false;
      }
      if (!selectIsDirty(currentSession())) {
        return true;
      }
      const decision = await new Promise<UnsavedDecision>((resolve) => {
        set({ pendingDecision: { resolve } });
      });
      if (decision === "cancel") {
        return false;
      }
      if (decision === "discard") {
        return true;
      }
      const saved = await get().save();
      // 写盘期间仍可编辑：有新草稿时不能继续切换或关闭文档
      return saved && !selectIsDirty(currentSession());
    }

    async function loadDocument(path: string): Promise<void> {
      dispatch({ type: "load-started", path, name: baseName(path) });
      const generation = currentSession().generation;
      try {
        const snapshot = await getBridge().readDocument(path);
        // 结果已经过期（期间打开了别的文件或关闭了文档）：不仅不更新状态，也不产生任何副作用
        if (currentSession().generation !== generation) {
          return;
        }
        const { path: resolved, name, text, modifiedAt, revision } = snapshot;
        dispatch({
          type: "load-succeeded",
          generation,
          path: resolved,
          name,
          rawText: text,
          modifiedAt,
          revision,
        });
        const settings = useSettingsStore.getState();
        settings.rememberDocument(resolved, name);
        settings.setLastDocumentPath(resolved);
      } catch (error) {
        dispatch({ type: "load-failed", generation, message: toUserMessage(error) });
      }
    }

    function scheduleRecheck(delay: number, attempt: number): void {
      clearRecheckTimer();
      recheckTimer = setTimeout(() => {
        recheckTimer = null;
        void runRecheck(attempt);
      }, delay);
    }

    async function runRecheck(attempt: number): Promise<void> {
      if (recheckRunning) {
        // 已有一次检查在进行，记下来，等它结束后再补一次
        recheckQueued = true;
        return;
      }
      recheckRunning = true;
      try {
        await recheckDisk(attempt);
      } finally {
        recheckRunning = false;
      }
      if (recheckQueued) {
        recheckQueued = false;
        await runRecheck(0);
      }
    }

    async function recheckDisk(attempt: number): Promise<void> {
      const session = currentSession();
      const { path, generation } = session;
      if (path === null || session.status !== "open") {
        return;
      }
      // 保存进行中时基线尚未更新，等保存结束再读，否则会把刚写出的内容误判为外部修改
      if (inflightSave !== null) {
        await inflightSave;
      }
      if (currentSession().generation !== generation) {
        return;
      }
      try {
        const snapshot = await getBridge().readDocument(path);
        dispatch({
          type: "disk-content",
          generation,
          rawText: snapshot.text,
          revision: snapshot.revision,
        });
      } catch (error) {
        handleRecheckFailure(error, generation, attempt);
      }
    }

    /**
     * 保存被磁盘拒绝（documentChanged）后立即读取一次磁盘，
     * 让冲突横幅展示的内容与实际阻止写入的版本一致；
     * 「保留我的修改」采纳的正是这次读到的版本。
     * 读取失败时沿用常规检查的重试与归类，避免冲突版本长期缺失。
     */
    async function recheckAfterConflict(generation: number): Promise<void> {
      const path = currentSession().path;
      if (path === null || currentSession().generation !== generation) {
        return;
      }
      try {
        const snapshot = await getBridge().readDocument(path);
        dispatch({
          type: "disk-content",
          generation,
          rawText: snapshot.text,
          revision: snapshot.revision,
        });
      } catch (error) {
        handleRecheckFailure(error, generation, 0);
      }
    }

    function handleRecheckFailure(error: unknown, generation: number, attempt: number): void {
      if (getCommandErrorCode(error) === "notFound") {
        dispatch({ type: "disk-missing", generation });
      } else if (attempt < MAX_RETRIES) {
        // 多数是对端正在写入造成的瞬时占用：稍后重试，持续失败才提示用户
        scheduleRecheck(RETRY_DELAY_MS, attempt + 1);
      } else {
        dispatch({ type: "disk-unreadable", generation, message: toUserMessage(error) });
      }
    }

    async function save(): Promise<boolean> {
      if (inflightSave !== null) {
        return inflightSave;
      }
      const session = currentSession();
      const { path, draftText, generation, lineEnding, bom, diskRevision, externalChange } = session;
      if (session.status !== "open" || path === null || draftText === null) {
        return true;
      }
      // 磁盘上未经确认的新版本尚待处理：先在冲突横幅上做出选择，再尝试写入
      if (externalChange === "modified") {
        return false;
      }
      const rawText = encodeDocumentText(draftText, { lineEnding, bom });
      dispatch({ type: "save-started", generation });
      const write = async (): Promise<boolean> => {
        try {
          const meta = await getBridge().writeDocument(path, rawText, diskRevision);
          dispatch({
            type: "save-succeeded",
            generation,
            savedText: draftText,
            modifiedAt: meta.modifiedAt,
            revision: meta.revision,
          });
          return true;
        } catch (error) {
          if (getCommandErrorCode(error) === "documentChanged") {
            // 磁盘版本与预期不符：内容原样保留在磁盘上，先读取归类再让用户决定
            dispatch({ type: "save-conflict", generation });
            await recheckAfterConflict(generation);
            return false;
          }
          dispatch({ type: "save-failed", generation, message: toUserMessage(error) });
          return false;
        }
      };
      const attempt = write().finally(() => {
        // 只在仍然是本次保存时清空，避免测试重置后悬挂的旧保存误清新的去重句柄
        if (inflightSave === attempt) {
          inflightSave = null;
        }
      });
      inflightSave = attempt;
      return attempt;
    }

    return {
      session: initialSession,
      mode: "view",
      pendingDecision: null,

      edit: (text) => dispatch({ type: "edited", text }),

      setMode: (mode) => set({ mode }),

      toggleMode: () => set((state) => ({ mode: state.mode === "view" ? "edit" : "view" })),

      notify: (message) => dispatch({ type: "notify", message }),

      dismissNotice: () => dispatch({ type: "dismiss-notice" }),

      openPath: async (path) => {
        const session = currentSession();
        // 已经打开（包括正在加载）的同一个文件不重复打开，以免打断正在进行的编辑
        if (session.path !== null && isSamePath(session.path, path)) {
          return;
        }
        if (!(await confirmLeaving())) {
          return;
        }
        await loadDocument(path);
      },

      openPaths: async (paths) => {
        const target = paths[0];
        if (target === undefined) {
          return;
        }
        try {
          const info = await getBridge().inspectPath(target);
          if (info.kind === "directory") {
            await useWorkspaceStore.getState().openWorkspace(target);
          } else if (info.kind === "file" && info.isMarkdown) {
            await get().openPath(target);
          } else {
            get().notify(
              info.kind === "file"
                ? "仅支持打开 Markdown 文件（.md / .markdown）"
                : "文件或文件夹不存在，可能已被移动或删除",
            );
          }
        } catch (error) {
          get().notify(toUserMessage(error));
        }
      },

      save,

      reload: async () => {
        // 与磁盘检查一致：等在途保存结束再读，避免旧保存结果复活已被放弃的草稿
        if (inflightSave !== null) {
          await inflightSave;
        }
        const { path, generation } = currentSession();
        if (path === null) {
          return;
        }
        try {
          const snapshot = await getBridge().readDocument(path);
          dispatch({
            type: "reload-succeeded",
            generation,
            rawText: snapshot.text,
            modifiedAt: snapshot.modifiedAt,
            revision: snapshot.revision,
          });
        } catch (error) {
          dispatch({ type: "disk-unreadable", generation, message: toUserMessage(error) });
        }
      },

      keepMine: () => dispatch({ type: "keep-mine" }),

      closeDocument: async () => {
        if (!(await confirmLeaving())) {
          return;
        }
        clearRecheckTimer();
        dispatch({ type: "close" });
        useSettingsStore.getState().setLastDocumentPath(null);
      },

      confirmClose: () => confirmLeaving(),

      resolveDecision: (decision) => {
        const pending = get().pendingDecision;
        set({ pendingDecision: null });
        pending?.resolve(decision);
      },

      handleFileChange: (event: FileChangeEvent) => {
        const session = currentSession();
        if (session.path !== null && isSamePath(session.path, event.path)) {
          scheduleRecheck(RECHECK_DEBOUNCE_MS, 0);
        }
        const root = useWorkspaceStore.getState().root;
        if (root !== null && isPathInside(event.path, root)) {
          useWorkspaceStore.getState().scheduleRefresh();
        }
      },

      reset: () => {
        clearRecheckTimer();
        get().resolveDecision("cancel");
        inflightSave = null;
        recheckRunning = false;
        recheckQueued = false;
        set({ session: initialSession, mode: "view", pendingDecision: null });
      },
    };
  });

  return useDocument;
}

export const useDocumentStore = createDocumentStore();

/** 当前状态下应该监听哪些目录，供应用在状态变化时同步给平台层。 */
export function selectCurrentWatches(
  session: DocumentSession,
  workspaceRoot: string | null,
) {
  return computeWatches(session.status === "closed" ? null : session.path, workspaceRoot);
}
