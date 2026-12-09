import { z } from "zod";
import type {
  DocumentMeta,
  DocumentSnapshot,
  FileChangeEvent,
  FileEntry,
  PathInfo,
  WorkspaceListing,
} from "./bridge";

/**
 * 跨进程数据的校验规则。
 * IPC 的另一端即使是自己写的，数据在进入应用之前也要先确认形状符合预期。
 */

const nonEmptyString = z.string().min(1);
const timestamp = z.number().int().nonnegative();
const byteCount = z.number().int().nonnegative();
const revision = z.string().regex(/^[a-f0-9]{64}$/);

export const documentSnapshotSchema = z.object({
  path: nonEmptyString,
  name: nonEmptyString,
  text: z.string(),
  modifiedAt: timestamp,
  size: byteCount,
  revision,
}) satisfies z.ZodType<DocumentSnapshot>;

export const documentMetaSchema = z.object({
  path: nonEmptyString,
  modifiedAt: timestamp,
  size: byteCount,
  revision,
}) satisfies z.ZodType<DocumentMeta>;

export const fileEntrySchema: z.ZodType<FileEntry> = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(["file", "directory"]),
  children: z.array(z.lazy(() => fileEntrySchema)).optional(),
});

export const workspaceListingSchema = z.object({
  root: nonEmptyString,
  entries: z.array(fileEntrySchema),
}) satisfies z.ZodType<WorkspaceListing>;

export const pathInfoSchema = z.object({
  kind: z.enum(["file", "directory", "missing"]),
  isMarkdown: z.boolean(),
}) satisfies z.ZodType<PathInfo>;

export const fileChangeEventSchema = z.object({
  path: nonEmptyString,
}) satisfies z.ZodType<FileChangeEvent>;

/** 解析外部数据；形状不符合预期时抛出带说明的错误。 */
export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`${what}返回的数据格式不符合预期`);
  }
  return parsed.data;
}
