/**
 * 路径工具。
 *
 * 路径属于哪种语法，完全由路径自身的写法决定（盘符、反斜杠），不依赖运行环境。
 * 这样同一份代码在 Windows 与 macOS 的 WebView、以及浏览器测试环境中行为一致，
 * 也让针对两种平台的单元测试可以在任何机器上运行。
 */

const WINDOWS_DRIVE = /^[A-Za-z]:[\\/]/;
const WINDOWS_UNC = /^\\\\[^\\]/;
const WINDOWS_VERBATIM = /^\\\\?\\/;
const DRIVE_ONLY = /^([A-Za-z]:)\/?(.*)$/;
const MARKDOWN_EXTENSIONS = ["md", "markdown"];

export interface SplitUrl {
  /** 不含锚点的部分，保持原始编码 */
  path: string;
  /** `#` 之后的部分 */
  hash: string;
}

/** 路径是否采用 Windows 语法（盘符、UNC 或 `\\?\` 前缀）。 */
export function isWindowsPath(path: string): boolean {
  return WINDOWS_DRIVE.test(path) || WINDOWS_UNC.test(path) || WINDOWS_VERBATIM.test(path);
}

/** 用于比较的路径键：统一分隔符、去掉结尾分隔符，Windows 路径转为小写。 */
export function pathKey(path: string): string {
  const posix = path.replace(/\\/g, "/");
  const trimmed = posix.length > 1 ? posix.replace(/\/+$/, "") : posix;
  return isWindowsPath(path) ? trimmed.toLowerCase() : trimmed;
}

export function isSamePath(left: string, right: string): boolean {
  return pathKey(left) === pathKey(right);
}

/** `child` 是否位于 `parent` 目录之内（不含相等的情况）。 */
export function isPathInside(child: string, parent: string): boolean {
  const childKey = pathKey(child);
  const parentKey = pathKey(parent);
  if (childKey === parentKey) {
    return false;
  }
  const prefix = parentKey.endsWith("/") ? parentKey : `${parentKey}/`;
  return childKey.startsWith(prefix);
}

/** 文件名（含扩展名）。 */
export function baseName(path: string): string {
  const trimmed = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const index = trimmed.lastIndexOf("/");
  return index === -1 ? trimmed : trimmed.slice(index + 1);
}

/** 父目录；根目录的父目录是它自身。 */
export function parentDir(path: string): string {
  const trimmed = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const index = trimmed.lastIndexOf("/");
  if (index < 0) {
    return "";
  }
  if (index === 0) {
    return "/";
  }
  const dir = trimmed.slice(0, index);
  if (!isWindowsPath(path)) {
    return dir;
  }
  // `C:` 单独出现时补回分隔符，成为盘符根 `C:\`
  return dir.length === 2 ? `${dir}\\` : toWindows(dir);
}

/** 拼接目录与名称，沿用 `dir` 的分隔符风格。 */
export function joinPath(dir: string, name: string): string {
  const slashed = dir.replace(/\\/g, "/");
  const base = slashed === "/" ? "/" : slashed.replace(/\/+$/, "");
  const joined = base === "" ? name : base.endsWith("/") ? `${base}${name}` : `${base}/${name}`;
  return isWindowsPath(dir) ? toWindows(joined) : joined;
}

/** 把 URL 中的路径部分与锚点分开。 */
export function splitUrl(url: string): SplitUrl {
  const index = url.indexOf("#");
  if (index === -1) {
    return { path: url, hash: "" };
  }
  return { path: url.slice(0, index), hash: url.slice(index + 1) };
}

/** 是否为受支持的 Markdown 文件（扩展名不区分大小写）。 */
export function isMarkdownPath(path: string): boolean {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) {
    return false;
  }
  return MARKDOWN_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase());
}

/**
 * 以 `baseDir` 为基准解析一个相对路径（也可以是以 `/` 或盘符开头的绝对路径），
 * 处理 `.`、`..` 与百分号编码，返回规范的绝对路径。
 */
export function resolveRelativePath(baseDir: string, relative: string): string {
  if (isWindowsPath(baseDir)) {
    return resolveWindows(baseDir.replace(/\\/g, "/"), relative.replace(/\\/g, "/"));
  }
  return resolvePosix(baseDir, relative);
}

function toWindows(posix: string): string {
  return posix.replace(/\//g, "\\");
}

function decodeUrlPath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // 百分号编码不合法时按字面处理
    return value;
  }
}

/** 逐段套用相对路径的各组成部分；`floor` 之前的层不会被 `..` 弹出。 */
function applySegments(stack: string[], target: string, floor: number): string[] {
  for (const segment of target.split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (stack.length > floor) {
        stack.pop();
      }
      continue;
    }
    stack.push(segment);
  }
  return stack;
}

function resolvePosix(baseDir: string, relative: string): string {
  const target = decodeUrlPath(relative);
  const rooted = target.startsWith("/");
  const base = rooted ? "" : baseDir.replace(/^\//, "");
  const rest = rooted ? target.slice(1) : target;
  return `/${applySegments(base.split("/").filter(Boolean), rest, 0).join("/")}`;
}

interface WindowsAnchor {
  /** 解析的起点：盘符、UNC 的主机与共享名，以及基准目录的各层 */
  stack: string[];
  /** 尚未处理的路径部分 */
  rest: string;
  /** `..` 最多弹出到的层数 */
  floor: number;
  /** 结果是否为 UNC 路径（`\\host\share\...`） */
  unc: boolean;
}

function windowsAnchor(baseDir: string, target: string): WindowsAnchor {
  const driveAbsolute = DRIVE_ONLY.exec(target);
  if (driveAbsolute) {
    const [, drive = "C:", rest = ""] = driveAbsolute;
    return { stack: [drive], rest, floor: 1, unc: false };
  }
  const base = baseDir.replace(/\/+$/, "");
  if (target.startsWith("//")) {
    return { stack: [], rest: target.slice(2), floor: 0, unc: true };
  }
  return base.startsWith("//") ? uncAnchor(base, target) : driveAnchor(base, target);
}

function uncAnchor(base: string, target: string): WindowsAnchor {
  const segments = base.slice(2).split("/").filter(Boolean);
  const rooted = target.startsWith("/");
  return {
    stack: rooted ? segments.slice(0, 2) : segments,
    rest: rooted ? target.slice(1) : target,
    floor: 2,
    unc: true,
  };
}

function driveAnchor(base: string, target: string): WindowsAnchor {
  const rooted = target.startsWith("/");
  const drive = DRIVE_ONLY.exec(`${base}/`)?.[1] ?? "C:";
  const own = stripDrive(base).split("/").filter(Boolean);
  return {
    stack: rooted ? [drive] : [drive, ...own],
    rest: rooted ? target.slice(1) : target,
    floor: 1,
    unc: false,
  };
}

function stripDrive(posix: string): string {
  return posix.replace(/^[A-Za-z]:\/?/, "");
}

function resolveWindows(baseDir: string, relative: string): string {
  const anchor = windowsAnchor(baseDir, decodeUrlPath(relative));
  const segments = applySegments([...anchor.stack], anchor.rest, anchor.floor);
  const [head, ...tail] = segments;
  let posix: string;
  if (anchor.unc) {
    posix = `/${segments.join("/")}`;
  } else if (tail.length === 0) {
    posix = `${head ?? "C:"}/`;
  } else {
    posix = segments.join("/");
  }
  return toWindows(posix);
}
