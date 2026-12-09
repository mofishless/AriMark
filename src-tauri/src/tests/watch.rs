//! 文件监听的集成测试：使用真实的 notify 后端和临时目录，
//! 分别经由 `WatchManager`（已解析的监听集合）与 `WatchState::apply`（`set_watches` 的核心逻辑）。

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use super::*;
use crate::commands::watch::{WatchRequest, WatchState};
use crate::watcher::{Sink, WatchManager};

/// 测试用的去重时间窗：比默认值短，减少等待
const WINDOW: Duration = Duration::from_millis(40);

/// 以给定的去重时间窗启动监听
fn start_manager(window: Duration, sink: Sink) -> WatchManager {
    WatchManager::start(window, sink).expect("启动监听")
}

/// `set_watches` 的入参
fn request(path: &Path, recursive: bool) -> WatchRequest {
    WatchRequest {
        path: path.to_string_lossy().into_owned(),
        recursive,
    }
}

/// 把 sink 收到的路径送进 channel
fn channel_sink() -> (Receiver<PathBuf>, Sink) {
    let (sender, receiver) = mpsc::channel();
    let sink: Sink = Arc::new(move |path| {
        sender.send(path.to_path_buf()).expect("接收端应存活");
    });
    (receiver, sink)
}

/// 等待 sink 收到指定路径；同批到达的其他路径直接忽略
fn wait_for(receiver: &Receiver<PathBuf>, expected: &Path) {
    let deadline = Instant::now() + EVENT_TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let path = receiver
            .recv_timeout(remaining)
            .unwrap_or_else(|error| panic!("未在限时内收到 {expected:?} 的事件：{error}"));
        if path == expected {
            return;
        }
    }
}

/// 等待足够久（远大于去重时间窗）后确认 sink 没有收到任何路径
fn assert_silent(receiver: &Receiver<PathBuf>) {
    let unexpected = receiver.recv_timeout(SILENCE);
    assert_eq!(unexpected, Err(RecvTimeoutError::Timeout), "不应收到事件");
}

#[test]
fn manager_reports_created_modified_and_removed_files() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    // 修改与删除的对象必须在监听开始前就存在
    write(&root.join("modified.md"), "v1");
    write(&root.join("removed.md"), "v1");
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(WINDOW, sink);
    manager
        .replace(vec![watch_spec(&root, true)])
        .expect("设置监听");

    write(&root.join("created.md"), "v1");
    wait_for(&receiver, &root.join("created.md"));

    write(&root.join("modified.md"), "v2");
    wait_for(&receiver, &root.join("modified.md"));

    fs::remove_file(root.join("removed.md")).expect("删除文件");
    wait_for(&receiver, &root.join("removed.md"));
}

#[test]
fn bursts_within_one_window_are_deduplicated() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(Duration::from_millis(200), sink);
    manager
        .replace(vec![watch_spec(&root, false)])
        .expect("设置监听");

    let path = root.join("burst.md");
    for version in 0..8 {
        write(&path, format!("version {version}"));
    }

    let mut emissions = 0;
    let deadline = Instant::now() + Duration::from_millis(800);
    while let Ok(received) =
        receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
    {
        assert_eq!(received, path, "只应出现被写入的文件");
        emissions += 1;
    }
    assert!(
        (1..=3).contains(&emissions),
        "8 次写入只应产生少量事件，实际 {emissions}"
    );
}

#[test]
fn changes_outside_watched_directories_produce_no_events() {
    let dir = scratch_dir();
    let watched = dir.path().join("watched");
    let other = dir.path().join("other");
    fs::create_dir(&watched).expect("创建目录");
    fs::create_dir(&other).expect("创建目录");
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(WINDOW, sink);
    manager
        .replace(vec![watch_spec(&canonical(&watched), true)])
        .expect("设置监听");

    write(&other.join("outside.md"), "x");
    assert_silent(&receiver);
}

#[test]
fn recursive_flag_controls_whether_subdirectories_are_watched() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    fs::create_dir(root.join("sub")).expect("创建目录");
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(WINDOW, sink);

    // 非递归：子目录里的变化不产生事件，直接子条目才产生
    manager
        .replace(vec![watch_spec(&root, false)])
        .expect("设置监听");
    write(&root.join("sub/nested.md"), "x");
    assert_silent(&receiver);
    write(&root.join("direct.md"), "x");
    wait_for(&receiver, &root.join("direct.md"));

    // 递归：子目录里的变化也产生事件
    manager
        .replace(vec![watch_spec(&root, true)])
        .expect("设置监听");
    write(&root.join("sub/deeper.md"), "x");
    wait_for(&receiver, &root.join("sub/deeper.md"));
}

#[test]
fn an_empty_set_stops_all_watching() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(WINDOW, sink);
    manager
        .replace(vec![watch_spec(&root, true)])
        .expect("设置监听");

    manager.replace(Vec::new()).expect("停止监听");
    write(&root.join("after.md"), "x");
    assert_silent(&receiver);
}

#[test]
fn a_failing_replacement_keeps_the_previous_watches() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    let missing = dir.path().join("missing");
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(WINDOW, sink);
    manager
        .replace(vec![watch_spec(&root, true)])
        .expect("设置监听");

    let error = manager
        .replace(vec![watch_spec(&root, true), watch_spec(&missing, true)])
        .expect_err("不存在的目录应导致替换失败");
    assert_eq!(error.code, ErrorCode::NotFound);

    write(&root.join("still-watched.md"), "x");
    wait_for(&receiver, &root.join("still-watched.md"));
}

#[test]
fn replacing_with_an_equivalent_set_keeps_watching() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    let (receiver, sink) = channel_sink();
    let mut manager = start_manager(WINDOW, sink);
    manager
        .replace(vec![watch_spec(&root, true)])
        .expect("设置监听");

    manager
        .replace(vec![watch_spec(&root, true)])
        .expect("相同集合应成功");
    write(&root.join("after.md"), "x");
    wait_for(&receiver, &root.join("after.md"));
}

#[test]
fn apply_validates_every_watch_path() {
    let dir = scratch_dir();
    let file = write(&dir.path().join("a.md"), "");
    let state = WatchState::default();
    let (_receiver, sink) = channel_sink();

    let error = state.apply(&[request(Path::new("relative"), true)], Arc::clone(&sink));
    expect_code(error, ErrorCode::InvalidPath);
    let error = state.apply(
        &[request(&dir.path().join("missing"), false)],
        Arc::clone(&sink),
    );
    expect_code(error, ErrorCode::NotFound);
    let error = state.apply(&[request(&file, false)], Arc::clone(&sink));
    expect_code(error, ErrorCode::NotDirectory);
}

#[test]
fn apply_starts_watching_and_an_empty_set_stops_everything() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    let state = WatchState::default();
    let (receiver, sink) = channel_sink();

    state
        .apply(&[request(&root, true)], Arc::clone(&sink))
        .expect("设置监听");
    write(&root.join("a.md"), "x");
    wait_for(&receiver, &root.join("a.md"));

    state.apply(&[], Arc::clone(&sink)).expect("停止监听");
    write(&root.join("b.md"), "x");
    assert_silent(&receiver);
}

#[test]
fn apply_keeps_previous_watches_when_a_new_path_is_invalid() {
    let dir = scratch_dir();
    let root = canonical(dir.path());
    let missing = dir.path().join("missing");
    let state = WatchState::default();
    let (receiver, sink) = channel_sink();
    state
        .apply(&[request(&root, true)], Arc::clone(&sink))
        .expect("设置监听");

    let error = state.apply(
        &[request(&root, true), request(&missing, true)],
        Arc::clone(&sink),
    );
    expect_code(error, ErrorCode::NotFound);

    write(&root.join("after.md"), "x");
    wait_for(&receiver, &root.join("after.md"));
}

#[test]
fn apply_accepts_equivalent_sets_in_any_order() {
    let dir = scratch_dir();
    fs::create_dir(dir.path().join("first")).expect("创建目录");
    fs::create_dir(dir.path().join("second")).expect("创建目录");
    let first = canonical(&dir.path().join("first"));
    let second = canonical(&dir.path().join("second"));
    let state = WatchState::default();
    let (receiver, sink) = channel_sink();

    state
        .apply(
            &[request(&first, false), request(&second, false)],
            Arc::clone(&sink),
        )
        .expect("设置监听");
    state
        .apply(
            &[request(&second, false), request(&first, false)],
            Arc::clone(&sink),
        )
        .expect("相同集合应成功");

    write(&second.join("b.md"), "x");
    wait_for(&receiver, &second.join("b.md"));
}
