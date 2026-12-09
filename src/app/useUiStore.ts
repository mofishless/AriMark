import { create } from "zustand";

/** 只在当前运行期间保持的界面状态，不做持久化。 */
export interface UiState {
  sidebarOpen: boolean;
  outlineOpen: boolean;
  toggleSidebar(): void;
  toggleOutline(): void;
}

export function createUiStore() {
  return create<UiState>()((set) => ({
    sidebarOpen: true,
    outlineOpen: true,
    toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
    toggleOutline: () => set((state) => ({ outlineOpen: !state.outlineOpen })),
  }));
}

export const useUiStore = createUiStore();
