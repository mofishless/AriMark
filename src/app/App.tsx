import { useMemo, type JSX } from "react";
import { DocumentBanners } from "./DocumentBanners";
import { DocumentPane } from "./DocumentPane";
import { Toolbar } from "./Toolbar";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { useAppShortcuts } from "./useAppShortcuts";
import { nextTheme, useAppTheme } from "./useAppTheme";
import { useDocumentNavigation } from "./useDocumentNavigation";
import { useUiStore } from "./useUiStore";
import {
  useCloseGuard,
  useFileChangeEvents,
  useOpenPathsEvents,
  useWatchesSync,
  useWindowTitle,
} from "./useWindowIntegration";
import { pickAndOpenDocument, pickAndOpenWorkspace } from "../document/documentActions";
import { selectFileLabel, selectIsDirty, selectText } from "../document/documentSession";
import { UnsavedChangesDialog } from "../document/UnsavedChangesDialog";
import { useDocumentStore } from "../document/useDocumentStore";
import { useBridge } from "../platform/bridgeContext";
import { useSettingsStore } from "../settings/useSettingsStore";
import { UpdateBanner } from "../updater/UpdateBanner";
import { UpdateDialog } from "../updater/UpdateDialog";
import { useStartupUpdateCheck } from "../updater/useStartupUpdateCheck";
import {
  selectUpdateButtonLabel,
  selectUpdatePending,
  useUpdateStore,
} from "../updater/useUpdateStore";
import { OutlinePanel } from "../viewer/OutlinePanel";
import { scanHeadings } from "../viewer/scanHeadings";
import { useSessionRestore } from "../workspace/sessionRestore";
import { useWorkspaceStore } from "../workspace/useWorkspaceStore";
import { WelcomeScreen } from "../workspace/WelcomeScreen";

const APP_NAME = "AriMark";

function buildWindowTitle(session: Parameters<typeof selectFileLabel>[0]): string {
  const fileLabel = selectFileLabel(session);
  return fileLabel === "" ? APP_NAME : `${fileLabel} - ${APP_NAME}`;
}

/** 应用的根组件：把工具栏、侧栏、文档主体、大纲与各种提示组合在一起。 */
export function App(): JSX.Element {
  const session = useDocumentStore((state) => state.session);
  const mode = useDocumentStore((state) => state.mode);
  const workspaceRoot = useWorkspaceStore((state) => state.root);
  const workspaceTree = useWorkspaceStore((state) => state.tree);
  const workspaceError = useWorkspaceStore((state) => state.error);
  const themeMode = useSettingsStore((state) => state.theme);
  const recentFiles = useSettingsStore((state) => state.recentFiles);
  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const outlineOpen = useUiStore((state) => state.outlineOpen);
  const bridge = useBridge();
  const updateStatus = useUpdateStore((state) => state.status);
  const updateVersion = useUpdateStore((state) => state.update?.version ?? null);

  const theme = useAppTheme(themeMode);
  useSessionRestore(bridge);
  useStartupUpdateCheck();
  useCloseGuard(bridge);
  useFileChangeEvents(bridge);
  useOpenPathsEvents(bridge);

  const isOpen = session.status === "open";
  const documentPath = session.status === "closed" ? null : session.path;
  const isDirty = selectIsDirty(session);
  const text = useMemo(() => selectText(session), [session]);
  const headings = useMemo(() => scanHeadings(text), [text]);
  const navigation = useDocumentNavigation(headings, documentPath);

  useWatchesSync(bridge, documentPath, workspaceRoot);
  useWindowTitle(bridge, buildWindowTitle(session));
  useAppShortcuts({
    save: () => {
      void useDocumentStore.getState().save();
    },
    openFile: () => {
      void pickAndOpenDocument(bridge);
    },
    openFolder: () => {
      void pickAndOpenWorkspace(bridge);
    },
    toggleMode: navigation.toggleMode,
  });

  const documentActions = useDocumentStore.getState();
  const settings = useSettingsStore.getState();

  return (
    <div className="app">
      <Toolbar
        fileName={session.name ?? ""}
        hasUnsavedChanges={isDirty}
        mode={mode}
        canSave={isOpen && isDirty}
        saving={session.saving}
        theme={themeMode}
        outlineVisible={outlineOpen}
        updateLabel={selectUpdateButtonLabel(updateStatus, updateVersion)}
        updateAvailable={selectUpdatePending(updateStatus)}
        onSelectMode={(next) => useDocumentStore.getState().setMode(next)}
        onOpenFile={() => void pickAndOpenDocument(bridge)}
        onOpenFolder={() => void pickAndOpenWorkspace(bridge)}
        onSave={() => void documentActions.save()}
        onToggleOutline={useUiStore.getState().toggleOutline}
        onCycleTheme={() => settings.setTheme(nextTheme(settings.theme))}
        onCheckUpdates={() => useUpdateStore.getState().openDialog()}
      />

      <div className="app-body">
        {workspaceRoot !== null && sidebarOpen && (
          <WorkspaceSidebar
            root={workspaceRoot}
            tree={workspaceTree}
            error={workspaceError}
            currentPath={documentPath}
            onSelect={(path) => void useDocumentStore.getState().openPath(path)}
          />
        )}

        <main className="pane">
          <div className="banners">
            <UpdateBanner />
            <DocumentBanners session={session} isDirty={isDirty} />
          </div>

          {session.status === "loading" && <div className="pane-empty">正在打开…</div>}
          {isOpen && documentPath !== null && (
            <DocumentPane
              theme={theme}
              text={text}
              documentPath={documentPath}
              mode={mode}
              headings={headings}
              scrollRequest={navigation.scrollRequest}
              onScrollHandled={navigation.handledScroll}
              onActiveIndexChange={navigation.setActiveIndex}
              onEdit={documentActions.edit}
              onOpenDocument={(path, hash) => void navigation.openDocumentLink(path, hash)}
            />
          )}
          {session.status === "closed" && (
            <WelcomeScreen
              recentFiles={recentFiles}
              demo={bridge.demo}
              onOpenFile={() => void pickAndOpenDocument(bridge)}
              onOpenFolder={() => void pickAndOpenWorkspace(bridge)}
              onOpenPath={(path) => void documentActions.openPaths([path])}
              onForgetPath={settings.forgetRecentFile}
            />
          )}
        </main>

        {outlineOpen && isOpen && (
          <OutlinePanel
            headings={headings}
            activeIndex={navigation.activeIndex}
            onSelect={navigation.selectHeading}
          />
        )}
      </div>

      <UnsavedChangesDialog />
      <UpdateDialog />
    </div>
  );
}
