//! 工作区列举（`list_entries`）的测试，使用真实的文件系统。

use std::fs;
use std::path::Path;

use crate::commands::workspace::{
    EntryKind, FileEntry, MAX_WORKSPACE_ENTRIES, into_listing, list_entries,
};

use super::*;

/// 构造期望的文件条目，路径基于规范化后的根目录。
/// `name` 用 `/` 分隔层级，拼接后使用系统原生的路径分隔符
fn file(root: &Path, name: &str) -> FileEntry {
    let parts: Vec<&str> = name.split('/').collect();
    let path = parts
        .iter()
        .fold(canonical(root), |path, part| path.join(part));
    let name = parts.last().copied().unwrap_or(name);
    FileEntry {
        name: name.into(),
        path: path.to_string_lossy().into_owned(),
        kind: EntryKind::File,
        children: None,
    }
}

/// 构造期望的目录条目，路径基于规范化后的根目录
fn directory(root: &Path, name: &str, children: Vec<FileEntry>) -> FileEntry {
    FileEntry {
        kind: EntryKind::Directory,
        children: Some(children),
        ..file(root, name)
    }
}

#[test]
fn lists_markdown_files_and_directories_that_contain_them() {
    let dir = scratch_dir();
    write(&dir.path().join("b.md"), "");
    write(&dir.path().join("notes/x.md"), "");
    write(&dir.path().join("deep/inner/leaf.markdown"), "");
    // 没有 Markdown 后代的目录与空目录都会被剪掉
    write(&dir.path().join("docs/readme.txt"), "");
    fs::create_dir(dir.path().join("empty")).expect("创建目录");

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES).expect("列举");
    assert_eq!(listing.root.as_path(), canonical(dir.path()));
    assert_eq!(
        listing.entries,
        [
            directory(
                dir.path(),
                "deep",
                vec![directory(
                    dir.path(),
                    "deep/inner",
                    vec![file(dir.path(), "deep/inner/leaf.markdown")],
                )],
            ),
            directory(dir.path(), "notes", vec![file(dir.path(), "notes/x.md")]),
            file(dir.path(), "b.md"),
        ]
    );
}

#[test]
fn sorts_directories_first_and_names_case_insensitively() {
    let dir = scratch_dir();
    for name in [
        "zeta.md",
        "Alpha.md",
        "beta.markdown",
        "Zulu/a.md",
        "alpha/a.md",
        "ALPHA/b.md",
    ] {
        write(&dir.path().join(name), "");
    }

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES).expect("列举");
    assert_eq!(
        names(&listing.entries),
        ["alpha", "Zulu", "Alpha.md", "beta.markdown", "zeta.md"]
    );
    let children = listing.entries[0]
        .children
        .as_deref()
        .expect("目录应带 children");
    assert_eq!(names(children), ["a.md", "b.md"]);
}

#[test]
fn skips_hidden_entries_and_node_modules() {
    let dir = scratch_dir();
    for name in [
        ".hidden.md",
        ".git/config.md",
        ".trash/old.md",
        "node_modules/pkg/README.md",
        "Node_Modules/other.md",
        "visible.md",
    ] {
        write(&dir.path().join(name), "");
    }

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES).expect("列举");
    assert_eq!(names(&listing.entries), ["visible.md"]);
}

#[test]
fn a_hidden_root_is_still_listed() {
    // 只有根目录的「子条目」才按隐藏规则跳过；根目录本身是用户明确选择的
    // （tempfile 的目录名以 . 开头，这里再显式验证一次）
    let dir = scratch_dir();
    let root = dir.path().join(".workspace");
    write(&root.join("a.md"), "");

    let listing = list_entries(&root, MAX_WORKSPACE_ENTRIES).expect("列举");
    assert_eq!(names(&listing.entries), ["a.md"]);
}

#[test]
fn entry_paths_are_absolute_and_canonical() {
    let dir = scratch_dir();
    write(&dir.path().join("notes/a b.md"), "");
    write(&dir.path().join("root.md"), "");

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES).expect("列举");
    let paths = listing
        .entries
        .iter()
        .flat_map(|entry| {
            std::iter::once(&entry.path)
                .chain(entry.children.iter().flatten().map(|child| &child.path))
        })
        .collect::<Vec<_>>();
    assert_eq!(paths.len(), 3);
    for path in paths {
        assert!(Path::new(path.as_str()).is_absolute(), "{path}");
        assert_eq!(
            Path::new(path.as_str()),
            canonical(Path::new(path)),
            "{path}"
        );
    }
}

#[test]
fn only_directories_carry_children() {
    let dir = scratch_dir();
    write(&dir.path().join("notes/a.md"), "");

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES).expect("列举");
    let directory = serde_json::to_value(&listing.entries[0]).expect("序列化");
    assert_eq!(directory["kind"], "directory");
    assert!(directory["children"].is_array());

    let children = listing.entries[0].children.as_deref().expect("children");
    let file = serde_json::to_value(&children[0]).expect("序列化");
    assert_eq!(
        file,
        serde_json::json!({ "name": "a.md", "path": children[0].path, "kind": "file" })
    );
}

#[test]
fn returns_too_many_entries_beyond_the_limit() {
    let dir = scratch_dir();
    for name in ["a.md", "b.md", "c.md", "d.md"] {
        write(&dir.path().join(name), "");
    }

    let error = expect_code(list_entries(dir.path(), 3), ErrorCode::TooManyEntries);
    assert!(error.message.contains('3'), "{}", error.message);
    assert_eq!(
        list_entries(dir.path(), 4)
            .expect("恰好等于上限")
            .entries
            .len(),
        4
    );
}

#[test]
fn hidden_entries_and_node_modules_do_not_count_toward_the_limit() {
    let dir = scratch_dir();
    write(&dir.path().join(".hidden.md"), "");
    write(&dir.path().join("node_modules/pkg/README.md"), "");
    write(&dir.path().join("a.md"), "");

    let listing = list_entries(dir.path(), 1).expect("被跳过的条目不占预算");
    assert_eq!(names(&listing.entries), ["a.md"]);
}

#[test]
fn the_limit_is_shared_across_subdirectories() {
    let dir = scratch_dir();
    write(&dir.path().join("sub/a.md"), "");
    write(&dir.path().join("b.md"), "");

    // sub、sub/a.md、b.md 共 3 个条目
    expect_code(list_entries(dir.path(), 2), ErrorCode::TooManyEntries);
    assert_eq!(
        list_entries(dir.path(), 3).expect("未超限").entries.len(),
        2
    );
}

#[test]
fn every_visited_entry_counts_even_if_it_ends_up_pruned() {
    let dir = scratch_dir();
    // docs（目录）、docs/a.txt（非 Markdown）、b.md = 3 个条目
    write(&dir.path().join("docs/a.txt"), "");
    write(&dir.path().join("b.md"), "");

    expect_code(list_entries(dir.path(), 2), ErrorCode::TooManyEntries);
    let listing = list_entries(dir.path(), 3).expect("未超限");
    assert_eq!(names(&listing.entries), ["b.md"]);
}

#[test]
fn rejects_invalid_roots() {
    let dir = scratch_dir();
    let file = write(&dir.path().join("a.md"), "");

    expect_code(
        list_entries(&dir.path().join("missing"), 10),
        ErrorCode::NotFound,
    );
    expect_code(list_entries(&file, 10), ErrorCode::NotDirectory);
    expect_code(
        list_entries(Path::new("relative"), 10),
        ErrorCode::InvalidPath,
    );
}

#[test]
fn workspace_limit_is_twenty_thousand() {
    assert_eq!(MAX_WORKSPACE_ENTRIES, 20_000);
}

#[test]
fn symlinks_are_neither_followed_nor_listed() {
    let dir = scratch_dir();
    let root = dir.path().join("root");
    let outside = dir.path().join("outside");
    write(&root.join("keep.md"), "");
    write(&outside.join("secret.md"), "");

    let linked = [
        symlink(&outside.join("secret.md"), &root.join("link.md")),
        symlink(&outside, &root.join("linkdir")),
    ];
    // Windows 未开启开发者模式时无法创建符号链接，此时跳过本用例
    if linked.contains(&false) {
        return;
    }

    let listing = list_entries(&root, MAX_WORKSPACE_ENTRIES).expect("列举");
    assert_eq!(names(&listing.entries), ["keep.md"]);
}

#[test]
fn an_unreadable_subdirectory_is_skipped() {
    let dir = scratch_dir();
    write(&dir.path().join("a.md"), "");
    write(&dir.path().join("locked/b.md"), "");
    write(&dir.path().join("open/c.md"), "");
    let locked = dir.path().join("locked");
    // 系统不支持收紧目录权限时（例如临时目录在 exFAT 上）跳过本用例
    if !deny_access(&locked) {
        return;
    }

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES);
    // 无论结果如何都先恢复权限，保证临时目录能被清理
    allow_listing(&locked);

    let listing = listing.expect("读不了的子目录不应让整个工作区失败");
    assert_eq!(names(&listing.entries), ["open", "a.md"]);
}

#[test]
fn an_unreadable_root_is_reported() {
    let dir = scratch_dir();
    write(&dir.path().join("a.md"), "");
    // 只拒绝「列出内容」，读取属性照旧，保证错误出在遍历这一步而不是路径解析
    if !deny_listing(dir.path()) {
        return;
    }

    let listing = list_entries(dir.path(), MAX_WORKSPACE_ENTRIES);
    allow_listing(dir.path());

    expect_code(listing, ErrorCode::PermissionDenied);
}

#[test]
fn the_listing_carries_the_canonical_root() {
    let dir = scratch_dir();
    write(&dir.path().join("a.md"), "");
    let canonical_root = canonical(dir.path());

    let tree = into_listing(list_entries(dir.path(), MAX_WORKSPACE_ENTRIES).expect("列举"));
    let root = canonical_root.to_string_lossy().into_owned();
    assert_eq!(tree.root, root);
    assert_eq!(
        serde_json::to_value(&tree).expect("序列化"),
        serde_json::json!({
            "root": root,
            "entries": [
                {
                    "name": "a.md",
                    "path": canonical_root.join("a.md").to_string_lossy(),
                    "kind": "file",
                },
            ],
        })
    );
}

/// 创建指向 `target` 的符号链接；系统不允许时返回 false
fn symlink(target: &Path, link: &Path) -> bool {
    #[cfg(windows)]
    {
        std::os::windows::fs::symlink_dir(target, link).is_ok()
            || std::os::windows::fs::symlink_file(target, link).is_ok()
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, link).is_ok()
    }
}
