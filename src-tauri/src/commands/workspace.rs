//! 工作区目录列举与路径探测。
//!
//! `list_entries` / `inspect` / `build_tree` 是不依赖 Tauri 的普通函数；
//! 两个 `#[tauri::command]` 只做薄封装。

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::AppHandle;
use walkdir::{DirEntry, Error as WalkError, WalkDir};

use super::allow_assets;
use crate::error::{AppError, ErrorCode};
use crate::paths::{
    ExistingPath, NormalizedPath, has_markdown_extension, resolve_directory, resolve_existing, text,
};

/// 工作区树允许遍历的条目总数上限
pub(crate) const MAX_WORKSPACE_ENTRIES: usize = 20_000;

/// 条目类别
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum EntryKind {
    File,
    Directory,
}

/// 工作区树中的一个条目
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FileEntry {
    pub(crate) name: String,
    /// 规范化后的绝对路径
    pub(crate) path: String,
    pub(crate) kind: EntryKind,
    /// 只有目录带子条目
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) children: Option<Vec<FileEntry>>,
}

/// 探测结果的类别
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum PathInfoKind {
    File,
    Directory,
    Missing,
}

/// `inspect_path` 的返回值
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PathInfo {
    pub(crate) kind: PathInfoKind,
    /// 仅当目标是 Markdown 普通文件时为 true
    pub(crate) is_markdown: bool,
}

/// 列举结果：规范化后的根目录及其直接子条目树
#[derive(Debug)]
pub(crate) struct WorkspaceListing {
    pub(crate) root: NormalizedPath,
    pub(crate) entries: Vec<FileEntry>,
}

/// 列出 `root` 的直接子条目（目录递归展开），整个树最多遍历 `max_entries` 个条目
pub(crate) fn list_entries(root: &Path, max_entries: usize) -> Result<WorkspaceListing, AppError> {
    let root = resolve_directory(root)?;
    let nodes = walk(root.as_path(), &mut EntryBudget::new(max_entries))?;
    let entries = build_tree(&nodes);
    Ok(WorkspaceListing { root, entries })
}

/// 先序遍历工作区。被跳过的条目不产生任何 IO，其余每个访问到的条目都占一个预算，
/// 超出预算立即停止，避免在过大的目录上长时间扫描。
/// 读不了的子目录（权限不足等）跳过并记录到 stderr，只有根目录读不了才算失败
fn walk(root: &Path, budget: &mut EntryBudget) -> Result<Vec<Node>, AppError> {
    let mut nodes = Vec::new();
    // filter_entry 保留判定为 true 的条目；被判掉的目录不会被打开，其子树因此不产生任何 IO
    let visible = |entry: &DirEntry| !is_skipped(entry.file_name());
    for item in WalkDir::new(root)
        .min_depth(1)
        .into_iter()
        .filter_entry(visible)
    {
        let entry = match item {
            Ok(entry) => entry,
            // depth 为 0 的错误对应根目录本身；其余错误来自子目录，跳过不影响其他内容
            Err(error) if error.depth() > 0 => {
                eprintln!("跳过无法读取的目录：{error}");
                continue;
            }
            Err(error) => return Err(traversal_error(error)),
        };
        budget.charge()?;
        // 只保留 Markdown 文件与目录；其余条目计入预算，但不进入结果
        nodes.extend(Node::from_entry(entry));
    }
    Ok(nodes)
}

/// 遍历得到的树节点：先序、带深度，是折叠成 `FileEntry` 树之前的中间形态
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Node {
    pub(crate) depth: usize,
    pub(crate) name: OsString,
    pub(crate) path: PathBuf,
    pub(crate) kind: NodeKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NodeKind {
    Directory,
    MarkdownFile,
}

impl Node {
    /// 不跟随符号链接：链接（无论指向文件还是目录）既不深入，也不当作文件收录，
    /// 以免绕出工作区或形成环
    fn from_entry(entry: DirEntry) -> Option<Self> {
        let file_type = entry.file_type();
        let kind = if file_type.is_dir() {
            NodeKind::Directory
        } else if file_type.is_file() && has_markdown_extension(Path::new(entry.file_name())) {
            NodeKind::MarkdownFile
        } else {
            return None;
        };
        Some(Self {
            depth: entry.depth(),
            name: entry.file_name().to_os_string(),
            path: entry.into_path(),
            kind,
        })
    }
}

/// 把先序节点序列折叠成目录树：没有 Markdown 后代的目录被剪掉，每一层各自排序。
/// 纯函数，不触碰文件系统
pub(crate) fn build_tree(nodes: &[Node]) -> Vec<FileEntry> {
    let mut entries = Vec::new();
    take_entries(nodes, 1, &mut entries);
    entries
}

/// 消费序列开头所有深度不小于 `level` 的节点，作为同一层的条目填入 `entries`，返回剩余部分
fn take_entries<'a>(nodes: &'a [Node], level: usize, entries: &mut Vec<FileEntry>) -> &'a [Node] {
    let mut rest = nodes;
    while let Some(node) = rest.first() {
        let Node { depth, kind, .. } = node;
        if *depth < level {
            break;
        }
        rest = &rest[1..];
        match kind {
            NodeKind::MarkdownFile => {
                entries.push(FileEntry::from_node(node, EntryKind::File, None))
            }
            NodeKind::Directory => {
                let mut children = Vec::new();
                rest = take_entries(rest, depth + 1, &mut children);
                // 空目录（没有 Markdown 后代）不保留
                if !children.is_empty() {
                    entries.push(FileEntry::from_node(
                        node,
                        EntryKind::Directory,
                        Some(children),
                    ));
                }
            }
        }
    }
    sort_entries(entries);
    rest
}

impl FileEntry {
    fn from_node(node: &Node, kind: EntryKind, children: Option<Vec<FileEntry>>) -> Self {
        Self {
            name: text(&node.name),
            path: text(&node.path),
            kind,
            children,
        }
    }
}

/// 目录在前、文件在后，各自按名称不区分大小写升序；
/// 仅大小写不同的同名条目再按原名排序，保证结果稳定
fn sort_entries(entries: &mut [FileEntry]) {
    entries.sort_by_cached_key(|entry| {
        (
            entry.kind == EntryKind::File,
            entry.name.to_lowercase(),
            entry.name.clone(),
        )
    });
}

/// 隐藏条目（名称以 `.` 开头）与 `node_modules` 整棵子树都不进入工作区
fn is_skipped(name: &OsStr) -> bool {
    let name = name.as_encoded_bytes();
    name.first() == Some(&b'.') || name.eq_ignore_ascii_case(b"node_modules")
}

/// walkdir 的错误：能取回原始 IO 错误时按 IO 错误归类（保留 Windows 错误码），否则给出文字说明
fn traversal_error(error: WalkError) -> AppError {
    let description = error.to_string();
    match error.into_io_error() {
        Some(error) => AppError::from_io(&error).context("遍历目录"),
        None => AppError::io(description),
    }
}

/// 条目预算：限制整个树遍历的条目总数
struct EntryBudget {
    limit: usize,
    remaining: usize,
}

impl EntryBudget {
    fn new(limit: usize) -> Self {
        Self {
            limit,
            remaining: limit,
        }
    }

    fn charge(&mut self) -> Result<(), AppError> {
        if self.remaining == 0 {
            return Err(AppError::too_many_entries(self.limit));
        }
        self.remaining -= 1;
        Ok(())
    }
}

/// 探测路径：存在时给出实际类别，不存在时为 missing；只有 Markdown 普通文件的 isMarkdown 为 true
pub(crate) fn inspect(path: &Path) -> Result<PathInfo, AppError> {
    let kind = match resolve_existing(path) {
        Ok(ExistingPath::File(file)) => {
            let is_markdown = file
                .file_name()
                .is_some_and(|name| has_markdown_extension(Path::new(name)));
            return Ok(PathInfo {
                kind: PathInfoKind::File,
                is_markdown,
            });
        }
        Ok(ExistingPath::Directory(_)) => PathInfoKind::Directory,
        // 既不是普通文件也不是目录（设备文件等）：按不存在处理
        Ok(ExistingPath::Other(_)) => PathInfoKind::Missing,
        Err(error) if error.code == ErrorCode::NotFound => PathInfoKind::Missing,
        Err(error) => return Err(error),
    };
    Ok(PathInfo {
        kind,
        is_markdown: false,
    })
}

/// `list_workspace` 的返回值：规范化后的根目录，以及根目录下的 Markdown 文件树
#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct WorkspaceTree {
    /// 规范化后的绝对路径。前端之后的路径比较都应以它为准：
    /// 对话框返回的可能是符号链接，或大小写不同的写法，与树里的路径对不上
    pub(crate) root: String,
    pub(crate) entries: Vec<FileEntry>,
}

/// 把内部的列举结果转成发给前端的形态
pub(crate) fn into_listing(listing: WorkspaceListing) -> WorkspaceTree {
    WorkspaceTree {
        root: listing.root.to_text(),
        entries: listing.entries,
    }
}

/// 列出工作区的直接子条目，并授权整个根目录给 asset protocol
#[tauri::command]
pub(crate) async fn list_workspace(app: AppHandle, root: &str) -> Result<WorkspaceTree, AppError> {
    let listing = list_entries(Path::new(root), MAX_WORKSPACE_ENTRIES)?;
    allow_assets(&app, listing.root.as_path())?;
    Ok(into_listing(listing))
}

/// 探测路径的类别
#[tauri::command]
pub(crate) async fn inspect_path(path: &str) -> Result<PathInfo, AppError> {
    inspect(Path::new(path))
}
