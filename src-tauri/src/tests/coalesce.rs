//! 监听器的纯逻辑测试：事件过滤、集合比较、去重线程。
//! 这里不使用真实的 notify 后端，事件全部是合成的。

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use notify::event::{AccessKind, AccessMode, CreateKind, ModifyKind, RemoveKind, RenameMode};
use notify::{Event, EventKind};

use super::*;
use crate::commands::watch::FsChange;
use crate::watcher::{Sink, changed_paths, coalesce, normalize_specs, same_specs};

#[test]
fn only_create_modify_and_remove_events_carry_paths() {
    let path = PathBuf::from("/notes/a.md");
    let relevant = [
        EventKind::Create(CreateKind::File),
        EventKind::Create(CreateKind::Any),
        EventKind::Modify(ModifyKind::Any),
        EventKind::Modify(ModifyKind::Name(RenameMode::To)),
        EventKind::Remove(RemoveKind::Any),
    ];
    for kind in relevant {
        let event = Event::new(kind).add_path(path.clone());
        assert_eq!(
            changed_paths(Ok(event)),
            BTreeSet::from([path.clone()]),
            "{kind:?}"
        );
    }

    let ignored = [
        EventKind::Any,
        EventKind::Other,
        EventKind::Access(AccessKind::Open(AccessMode::Read)),
        EventKind::Access(AccessKind::Close(AccessMode::Write)),
    ];
    for kind in ignored {
        let event = Event::new(kind).add_path(path.clone());
        assert!(changed_paths(Ok(event)).is_empty(), "{kind:?}");
    }
    // 监听本身的错误没有可通知的路径
    assert!(changed_paths(Err(notify::Error::path_not_found())).is_empty());
}

#[test]
fn paths_are_deduplicated_within_an_event() {
    let first = PathBuf::from("/a.md");
    let second = PathBuf::from("/b.md");
    let event = Event::new(EventKind::Modify(ModifyKind::Any))
        .add_path(first.clone())
        .add_path(second.clone())
        .add_path(first.clone());

    assert_eq!(changed_paths(Ok(event)), BTreeSet::from([first, second]));
}

#[test]
fn same_specs_ignores_order_and_duplicates() {
    let recursive = watch_spec(Path::new("/a"), true);
    let flat = watch_spec(Path::new("/b"), false);
    let flat_same_path = watch_spec(Path::new("/a"), false);
    let only_recursive = std::slice::from_ref(&recursive);

    assert!(same_specs(
        &[recursive.clone(), flat.clone()],
        &[flat.clone(), recursive.clone()]
    ));
    assert!(same_specs(
        &[recursive.clone(), recursive.clone()],
        only_recursive
    ));
    assert!(same_specs(&[], &[]));
    assert!(!same_specs(
        only_recursive,
        std::slice::from_ref(&flat_same_path)
    ));
    assert!(!same_specs(
        only_recursive,
        &[recursive.clone(), flat.clone()]
    ));
    assert!(!same_specs(&[], std::slice::from_ref(&flat)));
}

#[test]
fn normalize_specs_keeps_the_last_recursive_flag_and_sorts() {
    let specs = [
        watch_spec(Path::new("/b"), false),
        watch_spec(Path::new("/a"), true),
        watch_spec(Path::new("/a"), false),
    ];

    assert_eq!(
        normalize_specs(specs),
        [
            watch_spec(Path::new("/a"), false),
            watch_spec(Path::new("/b"), false)
        ]
    );
    assert!(normalize_specs(Vec::new()).is_empty());
}

#[test]
fn fs_change_payload_only_contains_the_path() {
    let payload = FsChange {
        path: "C:\\notes\\a.md".into(),
    };
    assert_eq!(
        serde_json::to_value(&payload).expect("序列化"),
        serde_json::json!({ "path": "C:\\notes\\a.md" })
    );
}

/// sink 的调用记录：路径与时刻
type Timeline = Arc<Mutex<Vec<(PathBuf, Instant)>>>;

/// 启动一个去重线程，返回向它投递事件的发送端、sink 的调用记录，以及线程句柄
fn spawn_coalescer(
    window: Duration,
) -> (
    mpsc::Sender<notify::Result<Event>>,
    Timeline,
    thread::JoinHandle<()>,
) {
    let (sender, receiver) = mpsc::channel();
    let timeline = Arc::new(Mutex::new(Vec::new()));
    let sink: Sink = {
        let timeline = Arc::clone(&timeline);
        Arc::new(move |path| {
            timeline
                .lock()
                .expect("调用记录的锁")
                .push((path.to_path_buf(), Instant::now()));
        })
    };
    let worker = thread::spawn(move || coalesce(receiver, window, sink));
    (sender, timeline, worker)
}

fn modify_event(path: &str) -> notify::Result<Event> {
    Ok(Event::new(EventKind::Modify(ModifyKind::Any)).add_path(PathBuf::from(path)))
}

#[test]
fn coalesce_emits_each_path_once_per_window() {
    let (sender, timeline, worker) = spawn_coalescer(Duration::from_millis(300));
    for _ in 0..20 {
        sender.send(modify_event("/a.md")).expect("投递事件");
        sender.send(modify_event("/b.md")).expect("投递事件");
    }
    // 发送端全部释放后去重线程会发完最后一批并退出
    drop(sender);
    worker.join().expect("去重线程应正常结束");

    let timeline = timeline.lock().expect("调用记录的锁");
    let paths: BTreeSet<PathBuf> = timeline.iter().map(|(path, _)| path.clone()).collect();
    assert_eq!(timeline.len(), 2, "一个窗口内同一路径只发一次");
    assert_eq!(
        paths,
        BTreeSet::from([PathBuf::from("/a.md"), PathBuf::from("/b.md")])
    );
}

#[test]
fn coalesce_ignores_events_without_relevant_paths() {
    let (sender, timeline, worker) = spawn_coalescer(Duration::from_millis(60));
    sender
        .send(Ok(Event::new(EventKind::Access(AccessKind::Open(
            AccessMode::Read,
        )))))
        .expect("投递事件");
    sender
        .send(Err(notify::Error::path_not_found()))
        .expect("投递错误");
    sender.send(modify_event("/kept.md")).expect("投递事件");
    drop(sender);
    worker.join().expect("去重线程应正常结束");

    let timeline = timeline.lock().expect("调用记录的锁");
    let paths: Vec<&Path> = timeline.iter().map(|(path, _)| path.as_path()).collect();
    assert_eq!(paths, [Path::new("/kept.md")]);
}

#[test]
fn coalesce_separates_bursts_into_different_windows() {
    const WINDOW: Duration = Duration::from_millis(60);
    let (sender, timeline, worker) = spawn_coalescer(WINDOW);
    sender.send(modify_event("/first.md")).expect("投递事件");
    thread::sleep(WINDOW * 4);
    sender.send(modify_event("/second.md")).expect("投递事件");
    drop(sender);
    worker.join().expect("去重线程应正常结束");

    let timeline = timeline.lock().expect("调用记录的锁");
    let paths: Vec<&Path> = timeline.iter().map(|(path, _)| path.as_path()).collect();
    assert_eq!(paths, [Path::new("/first.md"), Path::new("/second.md")]);
    let gap = timeline[1].1.duration_since(timeline[0].1);
    assert!(gap >= WINDOW, "两批事件应相隔至少一个时间窗，实际 {gap:?}");
}
