/**
 * 记录不应打断用户、但需要留痕的错误。
 *
 * 界面上通常已经有对应的提示，这里的输出供开发者通过开发者工具或日志定位问题。
 */
export function reportError(context: string, error: unknown): void {
  console.error(`[AriMark] ${context}`, error);
}
