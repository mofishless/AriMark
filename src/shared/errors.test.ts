import { describe, expect, it } from "vitest";
import { getCommandErrorCode, toUserMessage } from "./errors";

describe("toUserMessage", () => {
  it("Rust command 返回的结构化错误使用其消息", () => {
    const error = { code: "notFound", message: "文件不存在：a.md" };
    expect(toUserMessage(error)).toBe("文件不存在：a.md");
  });

  it("Error 实例使用其 message", () => {
    expect(toUserMessage(new Error("boom"))).toBe("boom");
  });

  it("非空字符串原样返回", () => {
    expect(toUserMessage("permission denied")).toBe("permission denied");
  });

  it("其他情况使用兜底消息", () => {
    expect(toUserMessage(undefined)).toBe("发生未知错误");
    expect(toUserMessage("")).toBe("发生未知错误");
    expect(toUserMessage({ code: 1 })).toBe("发生未知错误");
    expect(toUserMessage(null, "操作失败")).toBe("操作失败");
  });
});

describe("getCommandErrorCode", () => {
  it("结构化错误返回 code", () => {
    expect(getCommandErrorCode({ code: "tooLarge", message: "x" })).toBe("tooLarge");
  });

  it("非结构化错误返回 null", () => {
    expect(getCommandErrorCode(new Error("x"))).toBeNull();
    expect(getCommandErrorCode({ code: "missing message" })).toBeNull();
  });
});
