//! 路径解析与规范化的纯函数 / 轻量 IO 测试。

use std::ffi::OsStr;
use std::fs;
use std::path::Path;

use super::*;
use crate::paths::{
    ExistingPath, has_markdown_extension, parse_absolute, resolve_document_target,
    resolve_existing, resolve_markdown_file, temp_file_name,
};

#[test]
fn parse_absolute_accepts_absolute_paths() {
    let dir = scratch_dir();
    let path = dir.path().join("a.md");
    let parsed = parse_absolute(path.to_str().expect("utf-8 路径")).expect("绝对路径");
    assert_eq!(parsed, path);
}

#[test]
fn parse_absolute_rejects_relative_or_malformed_input() {
    // 这些输入在 Windows 与 unix 上都不是绝对路径
    for input in ["", "a.md", "a/b.md", ".", "..", "C:notes.md", r"\notes.md"] {
        expect_code(parse_absolute(input), ErrorCode::InvalidPath);
    }
}

#[test]
fn parse_absolute_rejects_nul_bytes() {
    let dir = scratch_dir();
    let input = format!("{}\0.md", dir.path().display());
    expect_code(parse_absolute(&input), ErrorCode::InvalidPath);
}

#[test]
fn markdown_extensions_are_matched_case_insensitively() {
    for name in [
        "a.md",
        "a.markdown",
        "A.MD",
        "Notes.MarkDown",
        "x.mD",
        "带 空格.markdown",
        "v1.2.md",
    ] {
        assert!(has_markdown_extension(Path::new(name)), "{name}");
    }
    for name in [
        "a.txt", "a.mdx", "a.md.bak", "md", "markdown", ".md", "a.md ", "a", "a.MD2",
    ] {
        assert!(!has_markdown_extension(Path::new(name)), "{name}");
    }
}

#[test]
fn markdown_extension_is_taken_from_the_file_name_not_the_directory() {
    assert!(!has_markdown_extension(Path::new(r"C:\notes.md\a.txt")));
    assert!(!has_markdown_extension(Path::new("/notes.markdown/readme")));
}

#[test]
fn temp_file_names_are_hidden_and_never_markdown() {
    let name = temp_file_name(OsStr::new("笔记.md"), "a1b2");
    let name = name.to_string_lossy().into_owned();
    assert!(name.starts_with(".笔记.md."), "{name}");
    assert!(name.ends_with(".a1b2.tmp"), "{name}");
    assert!(!has_markdown_extension(Path::new(&name)), "{name}");
}

#[test]
fn temp_file_names_differ_per_nonce() {
    let first = temp_file_name(OsStr::new("a.md"), "1");
    let second = temp_file_name(OsStr::new("a.md"), "2");
    assert_ne!(first, second);
}

#[test]
fn temp_file_names_stay_short_for_long_file_names() {
    let long = "长".repeat(200);
    let name = temp_file_name(OsStr::new(&long), "ff");
    let name = name.to_string_lossy();
    // 原名最多保留 64 个字符，远低于文件系统 255 的上限
    assert!(name.chars().count() < 80, "{name}");
}

#[test]
fn resolve_existing_classifies_files_directories_and_missing_paths() {
    let dir = scratch_dir();
    let file = write(&dir.path().join("a.md"), "# hi");
    let sub = dir.path().join("sub");
    fs::create_dir(&sub).expect("创建目录");

    let ExistingPath::File(resolved) = resolve_existing(&file).expect("文件") else {
        panic!("普通文件应解析为 File");
    };
    assert_eq!(resolved.as_path(), canonical(&file));

    let ExistingPath::Directory(resolved) = resolve_existing(&sub).expect("目录") else {
        panic!("目录应解析为 Directory");
    };
    assert_eq!(resolved.as_path(), canonical(&sub));

    expect_code(
        resolve_existing(&dir.path().join("missing.md")),
        ErrorCode::NotFound,
    );
}

#[test]
fn resolve_existing_rejects_relative_paths() {
    expect_code(resolve_existing(Path::new("a.md")), ErrorCode::InvalidPath);
}

#[test]
fn resolve_markdown_file_rejects_directories_and_other_types() {
    let dir = scratch_dir();
    fs::create_dir(dir.path().join("folder.md")).expect("创建目录");
    let text = write(&dir.path().join("a.txt"), "x");
    let notes = write(&dir.path().join("notes.MARKDOWN"), "x");

    expect_code(
        resolve_markdown_file(&dir.path().join("folder.md")),
        ErrorCode::IsDirectory,
    );
    expect_code(resolve_markdown_file(&text), ErrorCode::UnsupportedType);
    expect_code(
        resolve_markdown_file(&dir.path().join("missing.md")),
        ErrorCode::NotFound,
    );
    let resolved = resolve_markdown_file(&notes).expect("Markdown 文件");
    assert_eq!(resolved.as_path(), canonical(&notes));
}

#[test]
fn resolve_document_target_accepts_existing_markdown_files() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "old");

    let target = resolve_document_target(&path).expect("已存在的 Markdown 文件");
    assert_eq!(target.existing(), Some(canonical(&path).as_path()));
    assert_eq!(target.path(), canonical(&path));
    assert_eq!(target.directory().as_path(), canonical(dir.path()));
}

#[test]
fn resolve_document_target_accepts_new_files_in_existing_directories() {
    let dir = scratch_dir();

    let target = resolve_document_target(&dir.path().join("new.md")).expect("新文件");
    assert_eq!(target.existing(), None);
    assert_eq!(target.path(), canonical(dir.path()).join("new.md"));
    assert_eq!(target.directory().as_path(), canonical(dir.path()));
}

#[test]
fn resolve_document_target_requires_an_existing_directory() {
    let dir = scratch_dir();
    let file = write(&dir.path().join("a.md"), "old");

    expect_code(
        resolve_document_target(&dir.path().join("missing").join("a.md")),
        ErrorCode::NotDirectory,
    );
    // 父路径是文件而不是目录
    expect_code(
        resolve_document_target(&file.join("child.md")),
        ErrorCode::NotDirectory,
    );
}

#[test]
fn resolve_document_target_rejects_wrong_types() {
    let dir = scratch_dir();
    let text = write(&dir.path().join("a.txt"), "old");
    fs::create_dir(dir.path().join("folder.md")).expect("创建目录");

    expect_code(resolve_document_target(&text), ErrorCode::UnsupportedType);
    expect_code(
        resolve_document_target(&dir.path().join("b.txt")),
        ErrorCode::UnsupportedType,
    );
    expect_code(
        resolve_document_target(&dir.path().join("folder.md")),
        ErrorCode::IsDirectory,
    );
}

#[cfg(unix)]
#[test]
fn document_targets_follow_symlinks_to_the_real_file() {
    let dir = scratch_dir();
    let real = write(&dir.path().join("real.md"), "old");
    std::os::unix::fs::symlink("real.md", dir.path().join("link.md")).expect("创建符号链接");

    let target = resolve_document_target(&dir.path().join("link.md")).expect("链接指向的文件");
    // 保存时应替换真实文件本身，而不是把链接换成普通文件
    assert_eq!(target.path(), canonical(&real));
}
