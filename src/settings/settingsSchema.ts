import { z } from "zod";
import { isSamePath } from "../shared/paths";

export const themeModes = ["system", "light", "dark"] as const;
export type ThemeMode = (typeof themeModes)[number];

export interface RecentFile {
  path: string;
  name: string;
  /** 最后一次打开的时间，Unix 毫秒时间戳 */
  openedAt: number;
}

export const RECENT_FILES_LIMIT = 10;

export const PANEL_MIN_WIDTH = 180;
export const PANEL_MAX_WIDTH = 520;
const panelWidth = z.number().int().min(PANEL_MIN_WIDTH).max(PANEL_MAX_WIDTH);
const defaultWidths = { sidebarWidth: 240, outlineWidth: 232 };

/**
 * 持久化设置的校验规则。
 * 每个字段单独兜底：存储里的某一项损坏时，其余设置仍然可用。
 */
export const settingsSchema = z.object({
  theme: z.enum(themeModes).catch("system"),
  sidebarWidth: panelWidth.catch(defaultWidths.sidebarWidth),
  outlineWidth: panelWidth.catch(defaultWidths.outlineWidth),
  recentFiles: z
    .array(
      z.object({
        path: z.string().min(1),
        name: z.string(),
        openedAt: z.number(),
      }),
    )
    .catch([]),
  lastDocumentPath: z.string().min(1).nullable().catch(null),
  workspaceRoot: z.string().min(1).nullable().catch(null),
  autoCheckUpdates: z.boolean().catch(true),
});

export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  theme: "system",
  ...defaultWidths,
  recentFiles: [],
  lastDocumentPath: null,
  workspaceRoot: null,
  autoCheckUpdates: true,
};

/** 解析存储中的设置；整体不可用时退回默认值。 */
export function parseSettings(raw: unknown): Settings {
  const parsed = settingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...defaultSettings };
}

/** 把文件放到最近列表的最前面，去掉重复项，并限制数量。 */
export function upsertRecentFile(
  recent: readonly RecentFile[],
  file: RecentFile,
  limit = RECENT_FILES_LIMIT,
): RecentFile[] {
  const others = recent.filter((entry) => !isSamePath(entry.path, file.path));
  return [file, ...others].slice(0, limit);
}
