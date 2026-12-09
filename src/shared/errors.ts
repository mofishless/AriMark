import { z } from "zod";

/** Rust command 失败时 reject 出的结构化错误。 */
export interface CommandError {
  code: string;
  message: string;
}

export const commandErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export function toCommandError(error: unknown): CommandError | null {
  const parsed = commandErrorSchema.safeParse(error);
  return parsed.success ? parsed.data : null;
}

/** 把任意错误转换成可以直接展示给用户的消息。 */
export function toUserMessage(error: unknown, fallback = "发生未知错误"): string {
  const commandError = toCommandError(error);
  if (commandError) {
    return commandError.message;
  }
  if (error instanceof Error) {
    return error.message || fallback;
  }
  if (typeof error === "string" && error.trim() !== "") {
    return error;
  }
  return fallback;
}

export function getCommandErrorCode(error: unknown): string | null {
  return toCommandError(error)?.code ?? null;
}
