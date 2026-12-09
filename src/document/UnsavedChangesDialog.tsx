import type { JSX } from "react";
import { TextButton } from "../shared/IconButton";
import { useDocumentStore, type UnsavedDecision } from "./useDocumentStore";

/** 离开当前文档前，询问如何处理未保存的修改。只在 store 等待决定时渲染。 */
export function UnsavedChangesDialog(): JSX.Element | null {
  const pendingDecision = useDocumentStore((state) => state.pendingDecision);
  const resolveDecision = useDocumentStore((state) => state.resolveDecision);

  if (pendingDecision === null) {
    return null;
  }

  const decide = (decision: UnsavedDecision) => (): void => resolveDecision(decision);

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="unsaved-dialog-title">
        <h2 className="dialog-title" id="unsaved-dialog-title">
          是否保存修改？
        </h2>
        <p className="dialog-message">当前文档有尚未保存的修改。离开之前要保存吗？</p>
        <div className="dialog-actions">
          <TextButton onClick={decide("cancel")}>取消</TextButton>
          <TextButton variant="danger" onClick={decide("discard")}>
            不保存
          </TextButton>
          <TextButton variant="primary" onClick={decide("save")}>
            保存
          </TextButton>
        </div>
      </div>
    </div>
  );
}
