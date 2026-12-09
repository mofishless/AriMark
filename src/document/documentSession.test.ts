import { describe, expect, it } from "vitest";
import type { DocumentEvent, DocumentSession } from "./documentSession";
import {
  initialSession,
  reduceDocument,
  selectFileLabel,
  selectIsDirty,
  selectText,
} from "./documentSession";

const DOC = "/notes/a.md";

function open(rawText = "hello", revision = "r1"): DocumentSession {
  return apply(initialSession, [
    { type: "load-started", path: DOC, name: "a.md" },
    {
      type: "load-succeeded",
      generation: 1,
      path: DOC,
      name: "a.md",
      rawText,
      modifiedAt: 10,
      revision,
    },
  ]);
}

function apply(state: DocumentSession, events: readonly DocumentEvent[]): DocumentSession {
  return events.reduce(reduceDocument, state);
}

const loadFailed: DocumentEvent = { type: "load-failed", generation: 1, message: "文件不存在" };

describe("打开文档", () => {
  it("开始加载时进入 loading，代际递增，并记下路径与文件名", () => {
    const state = apply(open(), [{ type: "load-started", path: "/b.md", name: "b.md" }]);
    expect(state).toMatchObject({
      generation: 2,
      status: "loading",
      path: "/b.md",
      name: "b.md",
      savedText: null,
      draftText: null,
      notice: null,
    });
  });

  it("加载成功后进入 open，文本被规范化并记住原格式与磁盘版本", () => {
    const state = open("﻿line1\r\nline2\r\n", "rev-a");
    expect(state).toMatchObject({
      status: "open",
      path: DOC,
      name: "a.md",
      savedText: "line1\nline2\n",
      draftText: null,
      lineEnding: "CRLF",
      bom: true,
      modifiedAt: 10,
      diskRevision: "rev-a",
    });
    expect(selectIsDirty(state)).toBe(false);
    expect(selectText(state)).toBe("line1\nline2\n");
  });

  it("加载失败后回到 closed 并留下提示", () => {
    const state = apply(apply(initialSession, [{ type: "load-started", path: DOC, name: "a.md" }]), [
      loadFailed,
    ]);
    expect(state.status).toBe("closed");
    expect(state.notice).toEqual({ kind: "load-failed", message: "文件不存在" });
  });

  it("过期的加载结果与失败都被丢弃", () => {
    const state = apply(initialSession, [
      { type: "load-started", path: "/first.md", name: "first.md" },
      { type: "load-started", path: DOC, name: "a.md" },
      {
        type: "load-succeeded",
        generation: 1,
        path: "/first.md",
        name: "first.md",
        rawText: "old",
        modifiedAt: 1,
        revision: "r1",
      },
      loadFailed,
    ]);
    expect(state).toMatchObject({ status: "loading", path: DOC, generation: 2, notice: null });
  });
});

describe("编辑", () => {
  it("与基线不同时成为草稿", () => {
    const state = apply(open("hello"), [{ type: "edited", text: "hello world" }]);
    expect(state.draftText).toBe("hello world");
    expect(selectIsDirty(state)).toBe(true);
    expect(selectText(state)).toBe("hello world");
  });

  it("改回与基线相同则不再算作有修改", () => {
    const state = apply(open("hello"), [
      { type: "edited", text: "changed" },
      { type: "edited", text: "hello" },
    ]);
    expect(state.draftText).toBeNull();
    expect(selectIsDirty(state)).toBe(false);
  });

  it("文档未打开时忽略编辑", () => {
    expect(apply(initialSession, [{ type: "edited", text: "x" }])).toBe(initialSession);
    expect(apply(open(), [{ type: "close" }, { type: "edited", text: "x" }]).draftText).toBeNull();
  });
});

describe("保存", () => {
  const edited = apply(open("hello"), [{ type: "edited", text: "v1" }]);
  const startSave: DocumentEvent = { type: "save-started", generation: 1 };
  const saved: DocumentEvent = {
    type: "save-succeeded",
    generation: 1,
    savedText: "v1",
    modifiedAt: 20,
    revision: "rev-saved",
  };

  it("保存成功后基线更新、草稿清空、预期版本前移", () => {
    const state = apply(edited, [startSave, saved]);
    expect(state).toMatchObject({
      savedText: "v1",
      draftText: null,
      saving: false,
      modifiedAt: 20,
      diskRevision: "rev-saved",
    });
    expect(selectIsDirty(state)).toBe(false);
  });

  it("保存过程中继续输入的内容不会丢失", () => {
    const state = apply(edited, [
      startSave,
      { type: "edited", text: "v2" },
      saved,
    ]);
    expect(state).toMatchObject({ savedText: "v1", draftText: "v2", saving: false });
    expect(selectIsDirty(state)).toBe(true);
  });

  it("保存过程中撤回到旧基线，旧内容仍作为草稿保留", () => {
    const state = apply(edited, [
      startSave,
      { type: "edited", text: "hello" },
      saved,
    ]);
    expect(selectText(state)).toBe("hello");
    expect(state).toMatchObject({ savedText: "v1", draftText: "hello", saving: false });
  });

  it("保存被磁盘拒绝（版本不符）时退出保存状态并标记冲突", () => {
    const state = apply(edited, [startSave, { type: "save-conflict", generation: 1 }]);
    expect(state).toMatchObject({ saving: false, externalChange: "modified", draftText: "v1" });
  });

  it("不在保存过程中时忽略保存冲突事件", () => {
    expect(apply(edited, [{ type: "save-conflict", generation: 1 }])).toBe(edited);
  });

  it("保存失败后保留草稿并给出提示", () => {
    const state = apply(edited, [startSave, { type: "save-failed", generation: 1, message: "磁盘已满" }]);
    expect(state).toMatchObject({ savedText: "hello", draftText: "v1", saving: false });
    expect(state.notice).toEqual({ kind: "save-failed", message: "磁盘已满" });
  });

  it("过期的保存结果被丢弃", () => {
    const state = apply(edited, [
      startSave,
      { type: "load-started", path: "/b.md", name: "b.md" },
      {
        type: "load-succeeded",
        generation: 2,
        path: "/b.md",
        name: "b.md",
        rawText: "b",
        modifiedAt: 1,
        revision: "rb",
      },
      saved,
      { type: "save-failed", generation: 1, message: "x" },
    ]);
    expect(state).toMatchObject({ path: "/b.md", savedText: "b", draftText: null, notice: null });
  });

  it("保存成功会清除「保留我的修改」所针对的冲突标记", () => {
    const state = apply(edited, [
      { type: "disk-content", generation: 1, rawText: "external", revision: "rev-ext" },
      startSave,
      saved,
    ]);
    expect(state.externalChange).toBeNull();
    expect(state.conflictRevision).toBeNull();
  });
});

describe("磁盘上的外部修改", () => {
  const disk = (rawText: string, revision: string): DocumentEvent => ({
    type: "disk-content",
    generation: 1,
    rawText,
    revision,
  });

  it("磁盘版本与预期相同时状态完全不变（应用自己保存产生的事件）", () => {
    const opened = open("hello", "rev-1");
    expect(apply(opened, [disk("hello", "rev-1")])).toBe(opened);
  });

  it("文件被标记为已删除后又出现，且内容与基线相同，则清除标记", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "disk-missing", generation: 1 },
      disk("hello", "rev-1"),
    ]);
    expect(state).toMatchObject({
      savedText: "hello",
      draftText: null,
      externalChange: null,
      diskRevision: "rev-1",
    });
  });

  it("没有未保存修改时直接采用磁盘上的新内容", () => {
    const state = apply(open("hello\r\n", "rev-1"), [disk("new\r\nbody", "rev-2")]);
    expect(state).toMatchObject({
      savedText: "new\nbody",
      draftText: null,
      externalChange: null,
      lineEnding: "CRLF",
      diskRevision: "rev-2",
    });
  });

  it("版本变化但规范化文本相同（仅换行或 BOM 不同）也会更新格式", () => {
    const state = apply(open("line1\nline2\n", "rev-lf"), [disk("line1\r\nline2\r\n", "rev-crlf")]);
    expect(state).toMatchObject({
      savedText: "line1\nline2\n",
      lineEnding: "CRLF",
      diskRevision: "rev-crlf",
      externalChange: null,
    });
  });

  it("有未保存修改时保留草稿并标记冲突，记下冲突版本", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      disk("external", "rev-ext"),
    ]);
    expect(state).toMatchObject({
      savedText: "hello",
      draftText: "mine",
      externalChange: "modified",
      conflictRevision: "rev-ext",
      diskRevision: "rev-1",
    });
  });

  it("保存进行中忽略磁盘检查", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      { type: "save-started", generation: 1 },
      disk("external", "rev-ext"),
      { type: "disk-missing", generation: 1 },
    ]);
    expect(state.externalChange).toBeNull();
    expect(state.diskRevision).toBe("rev-1");
  });

  it("重新加载会放弃草稿并采用磁盘内容与版本", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      disk("external", "rev-ext"),
      {
        type: "reload-succeeded",
        generation: 1,
        rawText: "external",
        modifiedAt: 30,
        revision: "rev-ext",
      },
    ]);
    expect(state).toMatchObject({
      savedText: "external",
      draftText: null,
      externalChange: null,
      modifiedAt: 30,
      diskRevision: "rev-ext",
    });
  });

  it("选择保留我的修改：清除冲突标记并采纳冲突版本作为预期版本", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      disk("external", "rev-ext"),
      { type: "keep-mine" },
    ]);
    expect(state).toMatchObject({
      draftText: "mine",
      externalChange: null,
      savedText: "hello",
      diskRevision: "rev-ext",
      conflictRevision: null,
    });
  });

  it("没有冲突版本时（文件曾被删除）保留我的修改不改变预期版本", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      { type: "disk-missing", generation: 1 },
      { type: "keep-mine" },
    ]);
    expect(state).toMatchObject({ externalChange: null, diskRevision: null });
  });

  it("文件在冲突展示期间被删除时，连同冲突版本一并清空", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      diskContent("external", "rev-ext"),
      { type: "disk-missing", generation: 1 },
      { type: "keep-mine" },
    ]);
    // 不允许把已不存在的冲突版本当作预期版本，否则保存会陷入死循环
    expect(state).toMatchObject({ externalChange: null, diskRevision: null, conflictRevision: null });
  });

  it("磁盘版本再次变回预期版本时清除冲突标记", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "edited", text: "mine" },
      disk("external", "rev-ext"),
      disk("hello", "rev-1"),
    ]);
    expect(state.externalChange).toBeNull();
    expect(state.conflictRevision).toBeNull();
  });
});

describe("文件被删除与读取失败", () => {
  it("标记为已删除，用户仍可继续编辑；预期版本清空以只允许重建", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "disk-missing", generation: 1 },
      { type: "edited", text: "still typing" },
    ]);
    expect(state).toMatchObject({
      status: "open",
      externalChange: "deleted",
      draftText: "still typing",
      diskRevision: null,
    });
  });

  it("重新保存后清除已删除标记", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "disk-missing", generation: 1 },
      { type: "edited", text: "again" },
      { type: "save-started", generation: 1 },
      {
        type: "save-succeeded",
        generation: 1,
        savedText: "again",
        modifiedAt: 40,
        revision: "rev-again",
      },
    ]);
    expect(state.externalChange).toBeNull();
    expect(state.diskRevision).toBe("rev-again");
  });

  it("文件重新出现且本地没有修改时自动恢复", () => {
    const state = apply(open("hello", "rev-1"), [
      { type: "disk-missing", generation: 1 },
      diskContent("back", "rev-back"),
    ]);
    expect(state).toMatchObject({ savedText: "back", externalChange: null, diskRevision: "rev-back" });
  });

  it("读取失败只留下提示，不影响文档", () => {
    const state = apply(open("hello"), [
      { type: "disk-unreadable", generation: 1, message: "文件被占用" },
    ]);
    expect(state.notice).toEqual({ kind: "read-failed", message: "文件被占用" });
    expect(state.savedText).toBe("hello");
  });
});

describe("提示与关闭", () => {
  it("可以关闭提示", () => {
    const state = apply(open(), [
      { type: "notify", message: "仅支持 Markdown 文件" },
      { type: "dismiss-notice" },
    ]);
    expect(state.notice).toBeNull();
  });

  it("关闭文档回到初始状态；代际递增，使进行中的加载结果作废", () => {
    const state = apply(open(), [{ type: "close" }]);
    expect(state).toEqual({ ...initialSession, generation: 2 });
    const late: DocumentEvent = {
      type: "load-succeeded",
      generation: 1,
      path: DOC,
      name: "a.md",
      rawText: "late",
      modifiedAt: 1,
      revision: "r1",
    };
    expect(apply(state, [late])).toBe(state);
  });
});

describe("selectFileLabel", () => {
  it("显示文件名，有未保存修改时带圆点", () => {
    expect(selectFileLabel(open())).toBe("a.md");
    expect(selectFileLabel(apply(open(), [{ type: "edited", text: "x" }]))).toBe("a.md •");
    expect(selectFileLabel(initialSession)).toBe("");
  });
});

function diskContent(rawText: string, revision: string): DocumentEvent {
  return { type: "disk-content", generation: 1, rawText, revision };
}
