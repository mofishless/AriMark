/**
 * 没有附带类型定义的 markdown-it 插件。
 * 这里只声明我们实际用到的签名。
 */
declare module "markdown-it-footnote" {
  import type { MarkdownIt } from "markdown-it";

  const footnote: (md: MarkdownIt) => void;
  export default footnote;
}

declare module "markdown-it-deflist" {
  import type { MarkdownIt } from "markdown-it";

  const deflist: (md: MarkdownIt) => void;
  export default deflist;
}

declare module "markdown-it-task-lists" {
  import type { MarkdownIt } from "markdown-it";

  interface TaskListsOptions {
    enabled?: boolean;
  }

  const taskLists: (md: MarkdownIt, options?: TaskListsOptions) => void;
  export default taskLists;
}
