//! 工作区树的纯函数测试（`build_tree`，不触碰文件系统）与路径探测（`inspect`）的测试。

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use crate::commands::workspace::{
    FileEntry, Node, NodeKind, PathInfo, PathInfoKind, build_tree, inspect,
};

use super::*;

/// 构造一个先序遍历得到的树节点（路径与名字相同）
fn node(depth: usize, name: &str, kind: NodeKind) -> Node {
    node_at(depth, name, name, kind)
}

/// 构造一个先序遍历得到的树节点
fn node_at(depth: usize, name: &str, path: &str, kind: NodeKind) -> Node {
    Node {
        depth,
        name: OsString::from(name),
        path: PathBuf::from(path),
        kind,
    }
}

/// 目录条目的子条目
fn children_of(entry: &FileEntry) -> &[FileEntry] {
    entry.children.as_deref().expect("目录应带 children")
}

#[test]
fn build_tree_prunes_every_directory_without_markdown_descendants() {
    let nodes = [
        node(1, "a", NodeKind::Directory),
        node(2, "b", NodeKind::Directory),
        node(3, "c", NodeKind::Directory),
        node(4, "x.md", NodeKind::MarkdownFile),
        node(2, "empty", NodeKind::Directory),
        node(1, "top.md", NodeKind::MarkdownFile),
    ];

    let tree = build_tree(&nodes);
    assert_eq!(names(&tree), ["a", "top.md"]);
    // 中间各层目录因为后代里有 Markdown 而全部保留，空目录被剪掉
    let b = &children_of(&tree[0])[0];
    let c = &children_of(b)[0];
    assert_eq!((b.name.as_str(), c.name.as_str()), ("b", "c"));
    assert_eq!(names(children_of(c)), ["x.md"]);
}

#[test]
fn build_tree_sorts_each_level() {
    let nodes = [
        node(1, "z.md", NodeKind::MarkdownFile),
        node(1, "Beta", NodeKind::Directory),
        node(2, "y.md", NodeKind::MarkdownFile),
        node(1, "alpha.md", NodeKind::MarkdownFile),
    ];

    let tree = build_tree(&nodes);
    assert_eq!(names(&tree), ["Beta", "alpha.md", "z.md"]);
    assert_eq!(names(children_of(&tree[0])), ["y.md"]);
}

#[test]
fn build_tree_takes_names_and_paths_from_the_nodes() {
    let nodes = [
        node_at(1, "Notes", "/root/Notes", NodeKind::Directory),
        node_at(2, "a.md", "/root/Notes/a.md", NodeKind::MarkdownFile),
        node_at(2, "Sub", "/root/Notes/Sub", NodeKind::Directory),
        node_at(
            3,
            "b.markdown",
            "/root/Notes/Sub/b.markdown",
            NodeKind::MarkdownFile,
        ),
    ];

    let tree = build_tree(&nodes);
    assert_eq!(names(&tree), ["Notes"]);
    let notes = &tree[0];
    assert_eq!(
        (notes.name.as_str(), notes.path.as_str()),
        ("Notes", "/root/Notes")
    );
    // 目录在前、文件在后
    assert_eq!(names(children_of(notes)), ["Sub", "a.md"]);
    let sub = &children_of(notes)[0];
    assert_eq!(sub.path, "/root/Notes/Sub");
    assert_eq!(names(children_of(sub)), ["b.markdown"]);
    assert_eq!(children_of(sub)[0].path, "/root/Notes/Sub/b.markdown");
}

#[test]
fn build_tree_returns_nothing_for_no_nodes() {
    assert!(build_tree(&[]).is_empty());
}

#[test]
fn inspect_reports_files_directories_and_missing_paths() {
    let dir = scratch_dir();
    write(&dir.path().join("a.md"), "");
    write(&dir.path().join("b.MARKDOWN"), "");
    write(&dir.path().join("c.txt"), "");
    fs::create_dir(dir.path().join("sub")).expect("创建目录");
    // 目录即使以 .md 结尾也不是文件
    fs::create_dir(dir.path().join("folder.md")).expect("创建目录");

    let info = |kind: PathInfoKind| PathInfo {
        kind,
        is_markdown: false,
    };
    let markdown = PathInfo {
        kind: PathInfoKind::File,
        is_markdown: true,
    };
    let cases = [
        ("a.md", markdown),
        ("b.MARKDOWN", markdown),
        ("c.txt", info(PathInfoKind::File)),
        ("sub", info(PathInfoKind::Directory)),
        ("folder.md", info(PathInfoKind::Directory)),
        ("missing.md", info(PathInfoKind::Missing)),
        ("missing/deeper.md", info(PathInfoKind::Missing)),
    ];
    for (name, expected) in cases {
        let actual = inspect(&dir.path().join(name)).expect("探测路径");
        assert_eq!(actual, expected, "{name}");
    }
}

#[test]
fn path_info_serializes_with_lower_case_kinds_and_camel_case_keys() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "");

    let info = inspect(&path).expect("探测路径");
    assert_eq!(
        serde_json::to_value(info).expect("序列化"),
        serde_json::json!({ "kind": "file", "isMarkdown": true })
    );
    let missing = inspect(&dir.path().join("missing")).expect("探测路径");
    assert_eq!(
        serde_json::to_value(missing).expect("序列化"),
        serde_json::json!({ "kind": "missing", "isMarkdown": false })
    );
}

#[test]
fn inspect_rejects_relative_paths() {
    expect_code(inspect(Path::new("a.md")), ErrorCode::InvalidPath);
}
