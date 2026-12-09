/** 浏览器模式下内置的示例文档，也用于端到端测试。 */

export const DEMO_ROOT = "/示例";

export const demoFiles: Record<string, string> = {
  [`${DEMO_ROOT}/欢迎.md`]: `# 欢迎使用 AriMark

AriMark 是一款**轻量级的 Markdown 阅读器与编辑器**，专注于把本地文件读得舒服。
你可以随时按下快捷键，在*视图模式*与*编辑模式*之间切换。

## 它能做什么

- 打开本地的 Markdown 文件，或者整个文件夹
- 把文件直接拖进窗口就能打开
- 相对路径引用的图片可以正常显示
- 指向其他 Markdown 文件的链接会在应用内跳转，例如 [写作指南](写作指南.md)
- 也可以跳到本文的某一节，例如 [常用语法](#常用语法)

## 常用语法

### 文字

可以用 **加粗**、*斜体*、~~删除线~~ 和 \`行内代码\` 来表达重点。

> 引用块适合放置摘录或提示。

### 列表与任务

1. 第一步
2. 第二步
   - 缩进的子项
   - 另一个子项

- [x] 已完成的任务
- [ ] 还没做的任务

### 表格

| 模式 | 用途 | 快捷键 |
| --- | --- | --- |
| 视图 | 阅读 | Ctrl/Cmd + E |
| 编辑 | 修改 | Ctrl/Cmd + E |
| 保存 | 写回文件 | Ctrl/Cmd + S |

### 代码

~~~ts
interface Document {
  path: string;
  title: string;
}

function openDocument(path: string): Promise<Document> {
  return load(path);
}
~~~

### 脚注

Markdown 最初由 John Gruber 创建[^1]，如今已有统一的规范[^2]。

[^1]: 2004 年发布。
[^2]: CommonMark 与 GFM。

## 外部链接

[CommonMark 规范](https://commonmark.org/) 会交给系统浏览器打开。

## 原始 HTML

阅读模式中的 HTML 标签会显示为文本，不会嵌入网页。试试下面这行：

<div>这是原始 HTML，不是页面元素。</div>
`,
  [`${DEMO_ROOT}/写作指南.md`]: `# 写作指南

这篇文档的标题层级比较完整，可以用来体验右侧的大纲面板。

## 结构

### 标题层级

标题最多有六级，建议只用到三级。

##### 五级标题

###### 六级标题

### 段落与换行

段落之间留一个空行。
同一段落内的换行在渲染时会被合并为空格。

## 表达

### 强调

少用加粗， emphasis 才有力量。

### 定义列表

AriMark
: 一款 Markdown 阅读器与编辑器

工作区
: 用户打开的文件夹

## 检查清单

- [x] 确定主题
- [ ] 收集素材
- [ ] 完成初稿

## 参考链接

回到 [欢迎页](欢迎.md)。
`,
  [`${DEMO_ROOT}/进阶/快捷键.md`]: `# 快捷键

| 操作 | Windows | macOS |
| --- | --- | --- |
| 保存 | Ctrl + S | Cmd + S |
| 打开文件 | Ctrl + O | Cmd + O |
| 打开文件夹 | Ctrl + Shift + O | Cmd + Shift + O |
| 切换模式 | Ctrl + E | Cmd + E |

## 说明

在编辑模式下，编辑器自带的快捷键（查找、撤销、重做等）同样可用。
`,
};
