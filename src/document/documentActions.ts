import type { PlatformBridge } from "../platform/bridge";
import { isSamePath } from "../shared/paths";
import { toUserMessage } from "../shared/errors";
import { selectText } from "./documentSession";
import { useDocumentStore } from "./useDocumentStore";
import { scanHeadings, type HeadingRef } from "../viewer/scanHeadings";
import { useWorkspaceStore } from "../workspace/useWorkspaceStore";

/** 站内链接指向的位置：另一个文档，以及其中的某个标题。 */
export interface DocumentLink {
  path: string;
  hash: string;
}

export interface DocumentLinkResult {
  /** 文档是否成功打开（加载失败或用户取消时为 false） */
  opened: boolean;
  /** 链接指定的标题在文档大纲中的序号；没有指定或找不到时为 -1 */
  headingIndex: number;
  /** 打开后应当滚动到的位置 */
  anchor: DocumentLinkAnchor | null;
}

export type DocumentLinkAnchor =
  | { kind: "top" }
  | { kind: "heading"; heading: HeadingRef };

/** 通过系统对话框选择一个 Markdown 文件并打开。 */
export async function pickAndOpenDocument(bridge: PlatformBridge): Promise<void> {
  try {
    const path = await bridge.pickDocument();
    if (path !== null) {
      await useDocumentStore.getState().openPath(path);
    }
  } catch (error) {
    useDocumentStore.getState().notify(toUserMessage(error));
  }
}

/** 通过系统对话框选择一个文件夹，作为工作区打开。 */
export async function pickAndOpenWorkspace(bridge: PlatformBridge): Promise<void> {
  try {
    const root = await bridge.pickFolder();
    if (root !== null) {
      await useWorkspaceStore.getState().openWorkspace(root);
    }
  } catch (error) {
    useDocumentStore.getState().notify(toUserMessage(error));
  }
}

/** 打开站内链接指向的文档，并算出应当滚动到的位置。 */
export async function followDocumentLink(link: DocumentLink): Promise<DocumentLinkResult> {
  await useDocumentStore.getState().openPath(link.path);
  const session = useDocumentStore.getState().session;
  if (session.path === null || !isSamePath(session.path, link.path)) {
    return { opened: false, headingIndex: -1, anchor: null };
  }
  const headings = scanHeadings(selectText(session));
  const wanted = link.hash.trim().toLowerCase();
  const headingIndex =
    wanted === "" ? -1 : headings.findIndex((heading) => heading.id.toLowerCase() === wanted);
  const heading = headings[headingIndex];
  const anchor: DocumentLinkAnchor = heading === undefined ? { kind: "top" } : { kind: "heading", heading };
  return { opened: true, headingIndex, anchor };
}
