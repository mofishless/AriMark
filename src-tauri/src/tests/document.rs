//! 文档读取 / 原子写入的测试（真实文件系统）。

use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::Path;

use super::*;
use crate::atomic_write::write_atomically;
use crate::commands::document::{
    MAX_DOCUMENT_BYTES, SavedDocument, load, save as save_at_revision,
};

/// 只用于验证非冲突情形：自动带上当前文件版本或选择创建。
fn save(path: &Path, text: &str) -> Result<SavedDocument, AppError> {
    let current = load(path, MAX_DOCUMENT_BYTES).ok();
    let revision = current
        .as_ref()
        .map(|document| document.snapshot.revision.as_str());
    save_at_revision(path, text, revision)
}

#[test]
fn load_returns_content_name_size_and_normalized_path() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("笔记.md"), "# 你好\n");

    let document = load(&path, MAX_DOCUMENT_BYTES).expect("读取文档");
    let snapshot = &document.snapshot;
    assert_eq!(snapshot.text, "# 你好\n");
    assert_eq!(snapshot.name, "笔记.md");
    assert_eq!(snapshot.size, "# 你好\n".len() as u64);
    assert_eq!(snapshot.path, canonical(&path).to_string_lossy());
    assert_eq!(document.directory.as_path(), canonical(dir.path()));
    // 返回给前端的是不带 \\?\ 前缀的规范路径
    assert!(!snapshot.path.contains(r"\\?\"), "{}", snapshot.path);
}

#[test]
fn snapshot_serializes_with_camel_case_keys() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "x");
    let snapshot = load(&path, MAX_DOCUMENT_BYTES).expect("读取文档").snapshot;
    let json = serde_json::to_value(&snapshot).expect("序列化");
    let keys: BTreeSet<&str> = json
        .as_object()
        .expect("对象")
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(
        keys,
        BTreeSet::from(["path", "name", "text", "modifiedAt", "size", "revision"])
    );
    assert!(json["modifiedAt"].is_u64());
}

#[test]
fn load_reports_modified_time_in_unix_milliseconds() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "x");
    set_modified_ms(&path, 1_700_000_000_123);

    let snapshot = load(&path, MAX_DOCUMENT_BYTES).expect("读取文档").snapshot;
    assert_eq!(snapshot.modified_at, 1_700_000_000_123);
}

#[test]
fn load_keeps_the_byte_order_mark_in_text() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), b"\xEF\xBB\xBF# title");

    let snapshot = load(&path, MAX_DOCUMENT_BYTES).expect("读取文档").snapshot;
    assert_eq!(snapshot.text, "\u{feff}# title");
    // BOM 的 3 个字节计入大小
    assert_eq!(snapshot.size, 10);
}

#[test]
fn load_accepts_uppercase_extensions() {
    let dir = scratch_dir();
    let upper = write(&dir.path().join("NOTES.MD"), "a");
    let mixed = write(&dir.path().join("Notes.MarkDown"), "b");

    assert_eq!(
        load(&upper, MAX_DOCUMENT_BYTES)
            .expect("读取")
            .snapshot
            .text,
        "a"
    );
    assert_eq!(
        load(&mixed, MAX_DOCUMENT_BYTES)
            .expect("读取")
            .snapshot
            .text,
        "b"
    );
}

#[test]
fn load_rejects_missing_files() {
    let dir = scratch_dir();
    expect_code(
        load(&dir.path().join("missing.md"), MAX_DOCUMENT_BYTES),
        ErrorCode::NotFound,
    );
}

#[test]
fn load_rejects_relative_paths() {
    expect_code(
        load(Path::new("notes.md"), MAX_DOCUMENT_BYTES),
        ErrorCode::InvalidPath,
    );
}

#[test]
fn load_rejects_directories() {
    let dir = scratch_dir();
    fs::create_dir(dir.path().join("folder.md")).expect("创建目录");
    expect_code(
        load(&dir.path().join("folder.md"), MAX_DOCUMENT_BYTES),
        ErrorCode::IsDirectory,
    );
}

#[test]
fn load_rejects_non_markdown_files() {
    let dir = scratch_dir();
    for name in ["a.txt", "a.mdx", "a.html", "a.md.bak"] {
        let path = write(&dir.path().join(name), "x");
        expect_code(load(&path, MAX_DOCUMENT_BYTES), ErrorCode::UnsupportedType);
    }
}

#[test]
fn load_rejects_invalid_utf8() {
    let dir = scratch_dir();
    let path = write(
        &dir.path().join("a.md"),
        b"valid prefix \xFF\xFE and a tail",
    );
    expect_code(load(&path, MAX_DOCUMENT_BYTES), ErrorCode::NotUtf8);
}

#[test]
fn load_rejects_files_over_the_limit() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "0123456789abcdefg");
    let error = expect_code(load(&path, 16), ErrorCode::TooLarge);
    assert!(error.message.contains("17"), "{}", error.message);
}

#[test]
fn load_accepts_files_exactly_at_the_limit() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "0123456789abcdef");
    assert_eq!(load(&path, 16).expect("恰好等于上限").snapshot.size, 16);
}

#[test]
fn limit_is_ten_mebibytes() {
    assert_eq!(MAX_DOCUMENT_BYTES, 10 * 1024 * 1024);
}

#[test]
fn load_reads_read_only_files() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "content");
    set_readonly(&path, true);

    let text = load(&path, MAX_DOCUMENT_BYTES)
        .expect("只读文件应能读取")
        .snapshot
        .text;
    assert_eq!(text, "content");
    // 还原，否则 Windows 上临时目录无法清理
    set_readonly(&path, false);
}

#[cfg(windows)]
#[test]
fn load_gives_up_when_the_file_stays_locked_by_another_process() {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use std::time::{Duration, Instant};

    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "content");
    // 完全独占：其他句柄连读都打不开（Win32 错误码 32）
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&path)
        .expect("独占打开");

    let started = Instant::now();
    expect_code(load(&path, MAX_DOCUMENT_BYTES), ErrorCode::PermissionDenied);
    assert!(
        started.elapsed() >= Duration::from_millis(90),
        "应先重试 3 次、每次间隔 30ms 再放弃"
    );
    drop(lock);
}

#[cfg(windows)]
#[test]
fn load_succeeds_once_a_transient_lock_is_released() {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use std::time::Duration;

    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "content");
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&path)
        .expect("独占打开");
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(40));
        drop(lock);
    });

    let text = load(&path, MAX_DOCUMENT_BYTES)
        .expect("占用解除后应读到")
        .snapshot
        .text;
    assert_eq!(text, "content");
}

#[test]
fn save_overwrites_an_existing_file_and_returns_fresh_meta() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "old content that is longer");
    make_old(&path);

    let saved = save(&path, "新内容").expect("保存");
    assert_eq!(fs::read_to_string(&path).unwrap(), "新内容");
    assert_eq!(saved.meta.path, canonical(&path).to_string_lossy());
    assert_eq!(saved.meta.size, "新内容".len() as u64);
    // 修改时间是写入时新生成的，而不是沿用旧文件的
    assert!(
        saved.meta.modified_at > 86_400_000,
        "{}",
        saved.meta.modified_at
    );
    assert_eq!(saved.directory.as_path(), canonical(dir.path()));
    // 不留下临时文件
    assert_eq!(entry_names(dir.path()), ["a.md"]);
}

#[test]
fn meta_serializes_with_camel_case_keys() {
    let dir = scratch_dir();
    let path = dir.path().join("a.md");
    let meta = save(&path, "x").expect("保存").meta;
    let json = serde_json::to_value(&meta).expect("序列化");
    let keys: BTreeSet<&str> = json
        .as_object()
        .expect("对象")
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(
        keys,
        BTreeSet::from(["path", "modifiedAt", "size", "revision"])
    );
}

#[test]
fn save_creates_a_new_file() {
    let dir = scratch_dir();
    let path = dir.path().join("new.md");

    let saved = save(&path, "from scratch").expect("保存");
    assert_eq!(fs::read_to_string(&path).unwrap(), "from scratch");
    assert_eq!(saved.meta.path, canonical(&path).to_string_lossy());
    assert_eq!(saved.meta.size, 12);
    assert_eq!(entry_names(dir.path()), ["new.md"]);
}

#[test]
fn save_preserves_crlf_line_endings() {
    let dir = scratch_dir();
    let path = dir.path().join("crlf.md");
    let text = "line one\r\nline two\r\n\r\nline three\n";

    save(&path, text).expect("保存");
    assert_eq!(fs::read(&path).unwrap(), text.as_bytes());
}

#[test]
fn save_preserves_non_ascii_content_byte_for_byte() {
    let dir = scratch_dir();
    let path = dir.path().join("unicode.md");
    let text = "中文 \u{1F600} émoji — ünïcode";

    let saved = save(&path, text).expect("保存");
    assert_eq!(fs::read_to_string(&path).unwrap(), text);
    assert_eq!(saved.meta.size, text.len() as u64);
}

#[test]
fn save_accepts_exactly_the_maximum_utf8_byte_count() {
    let dir = scratch_dir();
    let path = dir.path().join("boundary.md");
    let multibyte = "中";
    let padding =
        usize::try_from(MAX_DOCUMENT_BYTES).expect("上限可表示为 usize") - multibyte.len();
    let text = format!("{}{multibyte}", "a".repeat(padding));

    let saved = save(&path, &text).expect("上限内应能保存");
    let loaded = load(&path, MAX_DOCUMENT_BYTES).expect("保存后应能打开");
    assert_eq!(saved.meta.size, MAX_DOCUMENT_BYTES);
    assert_eq!(loaded.snapshot.text, text);
}

#[test]
fn save_rejects_one_byte_over_the_limit_without_replacing_the_file() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("boundary.md"), "旧内容");
    let multibyte = "中";
    let padding =
        usize::try_from(MAX_DOCUMENT_BYTES).expect("上限可表示为 usize") - multibyte.len();
    let text = format!("{}{multibyte}!", "a".repeat(padding));

    expect_code(save(&path, &text), ErrorCode::TooLarge);
    assert_eq!(
        fs::read_to_string(&path).expect("读取未被覆盖的文件"),
        "旧内容"
    );
    assert_eq!(entry_names(dir.path()), ["boundary.md"]);
}

#[test]
fn save_with_old_revision_preserves_external_content_even_when_size_and_mtime_match() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("versioned.md"), "old\n");
    make_old(&path);
    let original = load(&path, MAX_DOCUMENT_BYTES)
        .expect("读取旧版本")
        .snapshot;
    write(&path, "new\n");
    make_old(&path);
    let external = load(&path, MAX_DOCUMENT_BYTES)
        .expect("读取外部版本")
        .snapshot;
    assert_eq!(
        (original.modified_at, original.size),
        (external.modified_at, external.size)
    );

    expect_code(
        save_at_revision(&path, "my draft", Some(&original.revision)),
        ErrorCode::DocumentChanged,
    );
    assert_eq!(fs::read_to_string(&path).expect("原文件仍可读"), "new\n");
    assert_eq!(entry_names(dir.path()), ["versioned.md"]);

    let saved = save_at_revision(&path, "my draft", Some(&external.revision))
        .expect("显式确认外部版本后可以保存");
    let current = load(&path, MAX_DOCUMENT_BYTES)
        .expect("保存后可读")
        .snapshot;
    assert_eq!(saved.meta.revision, current.revision);
    assert_eq!(current.text, "my draft");
}

#[test]
fn conditional_create_never_overwrites_an_existing_document() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("recreated.md"), "由其他编辑器创建");

    expect_code(
        save_at_revision(&path, "草稿", None),
        ErrorCode::DocumentChanged,
    );
    assert_eq!(
        fs::read_to_string(&path).expect("仍可读取"),
        "由其他编辑器创建"
    );
    assert_eq!(entry_names(dir.path()), ["recreated.md"]);
}

#[test]
fn save_leaves_sibling_files_untouched() {
    let dir = scratch_dir();
    let other = write(&dir.path().join("other.md"), "keep me");
    let path = write(&dir.path().join("a.md"), "old");

    save(&path, "new").expect("保存");
    assert_eq!(fs::read_to_string(&other).unwrap(), "keep me");
    assert_eq!(entry_names(dir.path()), ["a.md", "other.md"]);
}

#[test]
fn save_rejects_a_missing_parent_directory() {
    let dir = scratch_dir();
    expect_code(
        save(&dir.path().join("missing").join("a.md"), "x"),
        ErrorCode::NotDirectory,
    );
}

#[test]
fn save_rejects_a_read_only_target_without_touching_it() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "keep");
    set_readonly(&path, true);

    expect_code(save(&path, "changed"), ErrorCode::PermissionDenied);
    assert_eq!(fs::read_to_string(&path).unwrap(), "keep");
    assert_eq!(entry_names(dir.path()), ["a.md"]);
    // 还原，否则 Windows 上临时目录无法清理
    set_readonly(&path, false);
}

#[test]
fn save_rejects_non_markdown_and_directory_targets() {
    let dir = scratch_dir();
    let text = write(&dir.path().join("a.txt"), "old");
    fs::create_dir(dir.path().join("folder.md")).expect("创建目录");

    expect_code(save(&text, "x"), ErrorCode::UnsupportedType);
    expect_code(
        save(&dir.path().join("b.txt"), "x"),
        ErrorCode::UnsupportedType,
    );
    expect_code(
        save(&dir.path().join("folder.md"), "x"),
        ErrorCode::IsDirectory,
    );
    expect_code(save(Path::new("relative.md"), "x"), ErrorCode::InvalidPath);
}

#[test]
fn save_cleans_up_the_temp_file_when_writing_fails() {
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "old");

    let error = write_atomically(
        &path,
        true,
        |_| Err(io::Error::other("disk full")),
        || Ok(()),
    )
    .expect_err("写入应失败");
    assert_eq!(error.code, ErrorCode::Io);
    assert!(error.message.contains("disk full"), "{}", error.message);
    assert_eq!(fs::read_to_string(&path).unwrap(), "old");
    assert_eq!(entry_names(dir.path()), ["a.md"]);
}

#[cfg(windows)]
#[test]
fn save_reports_a_busy_target_without_leaving_temp_files() {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;

    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "old");
    // 允许读写但不允许删除：目标无法被 rename 替换
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(3)
        .open(&path)
        .expect("打开");

    expect_code(save(&path, "new"), ErrorCode::PermissionDenied);
    assert_eq!(fs::read_to_string(&path).unwrap(), "old");
    assert_eq!(entry_names(dir.path()), ["a.md"]);
    drop(lock);
}

#[cfg(unix)]
#[test]
fn save_keeps_the_original_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let dir = scratch_dir();
    let path = write(&dir.path().join("private.md"), "old");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).expect("收紧权限");

    save(&path, "new").expect("保存");
    let mode = fs::metadata(&path).expect("读取权限").permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
}
