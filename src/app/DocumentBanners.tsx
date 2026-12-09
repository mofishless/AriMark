import type { JSX } from "react";
import { ConflictBanner } from "../document/ConflictBanner";
import { NoticeBanner } from "../document/NoticeBanner";
import type { DocumentSession } from "../document/documentSession";
import { useDocumentStore } from "../document/useDocumentStore";

export interface DocumentBannersProps {
  session: DocumentSession;
  isDirty: boolean;
}

/** 文档上方的提示条：外部修改冲突、打开或保存失败等。 */
export function DocumentBanners({ session, isDirty }: DocumentBannersProps): JSX.Element | null {
  const actions = useDocumentStore.getState();
  const isOpen = session.status === "open";

  return (
    <>
      {session.externalChange !== null && isOpen && (
        <ConflictBanner
          change={session.externalChange}
          canSave={isDirty}
          onReload={() => void actions.reload()}
          onKeepMine={actions.keepMine}
          onClose={() => void actions.closeDocument()}
        />
      )}
      {session.notice !== null && (
        <NoticeBanner
          notice={session.notice}
          onDismiss={actions.dismissNotice}
          onRetry={() => void actions.reload()}
        />
      )}
    </>
  );
}
