//! 文件系统监听：封装 notify，并把事件按时间窗去重后交给 sink。
//!
//! 事件流向：notify 后端线程 → channel → 常驻的去重线程 → sink。
//! sink 是可注入的：Tauri 命令里用 `AppHandle::emit` 发事件，测试里把路径送进 channel。

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

use notify::{Config, Event, EventKind, EventKindMask, RecommendedWatcher, RecursiveMode, Watcher};

use crate::error::AppError;

/// 去重时间窗：从首条事件起算，窗口内出现的路径去重后一起发出。
/// 一次保存会产生创建、写入、改名等多条事件，时间窗把它们合并成少量通知
pub(crate) const COALESCE_WINDOW: Duration = Duration::from_millis(200);

/// 事件出口，参数是受影响条目的绝对路径（notify 原样给出的路径）
pub(crate) type Sink = Arc<dyn Fn(&Path) + Send + Sync>;

/// 一条监听：目录 + 是否递归
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct WatchSpec {
    pub(crate) path: PathBuf,
    pub(crate) recursive: bool,
}

/// 当前生效的监听
struct Active {
    /// 必须一直存活：notify 的 watcher 一旦被 drop，监听随之中断。只持有、不读取
    _watcher: RecommendedWatcher,
    specs: Vec<WatchSpec>,
}

/// 监听集合的管理者，负责「整体替换」的原子性，背后是一个常驻的去重线程
pub(crate) struct WatchManager {
    events: Sender<notify::Result<Event>>,
    active: Option<Active>,
}

impl WatchManager {
    /// 启动常驻的去重线程（随进程结束，不单独关闭）
    pub(crate) fn start(window: Duration, sink: Sink) -> Result<Self, AppError> {
        let (events, receiver) = mpsc::channel();
        thread::Builder::new()
            .name("arimark-fs-coalesce".into())
            .spawn(move || coalesce(receiver, window, sink))
            .map_err(|error| AppError::from_io(&error).context("启动文件监听线程"))?;
        Ok(Self {
            events,
            active: None,
        })
    }

    /// 整体替换监听集合：
    /// - 新集合与当前集合等价时直接返回，不重建；
    /// - 先为新集合完整建立 watcher，全部成功后才替换旧的；
    /// - 任一路径失败则保持原状并返回错误；
    /// - 空集合表示停止全部监听。
    pub(crate) fn replace(&mut self, specs: Vec<WatchSpec>) -> Result<(), AppError> {
        let specs = normalize_specs(specs);
        if same_specs(self.current_specs(), &specs) {
            return Ok(());
        }
        if specs.is_empty() {
            self.active = None;
            return Ok(());
        }
        // 旧 watcher 在赋值时被丢弃、停止产生事件；赋值之前的任何失败都不会影响它
        self.active = Some(build_watcher(&self.events, specs)?);
        Ok(())
    }

    fn current_specs(&self) -> &[WatchSpec] {
        self.active
            .as_ref()
            .map_or(&[], |active| active.specs.as_slice())
    }
}

/// 为新集合完整建立 watcher；任何一个路径失败，已经建立的监听都随返回值一起被丢弃
fn build_watcher(
    events: &Sender<notify::Result<Event>>,
    specs: Vec<WatchSpec>,
) -> Result<Active, AppError> {
    // 在源头就只订阅内容变化类事件（Access 类不会进入 channel）；Any / Other 类仍会透传，由 changed_paths 过滤
    let config = Config::default().with_event_kinds(EventKindMask::CORE);
    let mut watcher = RecommendedWatcher::new(events.clone(), config)
        .map_err(|error| AppError::from(error).context("初始化文件监听"))?;
    for spec in &specs {
        let WatchSpec { path, recursive } = spec;
        let mode = if *recursive {
            RecursiveMode::Recursive
        } else {
            RecursiveMode::NonRecursive
        };
        watcher
            .watch(path, mode)
            .map_err(|error| AppError::from(error).context("监听目录"))?;
    }
    Ok(Active {
        _watcher: watcher,
        specs,
    })
}

/// 去重线程的主体：等到第一条事件后开一个固定长度的时间窗，
/// 把窗口内出现的路径去重后依次交给 sink；channel 关闭时发完最后一批即退出
pub(crate) fn coalesce(receiver: Receiver<notify::Result<Event>>, window: Duration, sink: Sink) {
    while let Ok(first) = receiver.recv() {
        let mut paths = changed_paths(first);
        let deadline = Instant::now() + window;
        // 超时（窗口结束）与 channel 关闭都会结束内层循环
        while let Ok(event) =
            receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
        {
            paths.extend(changed_paths(event));
        }
        paths.iter().for_each(|path| sink(path));
    }
}

/// 取出事件中需要通知的路径：只保留 Create / Modify / Remove 类，Access 与 Other 类忽略
pub(crate) fn changed_paths(event: notify::Result<Event>) -> BTreeSet<PathBuf> {
    match event {
        Ok(event) if is_change(event.kind) => event.paths.into_iter().collect(),
        Ok(_) => BTreeSet::new(),
        // 监听本身的错误没有可通知的路径，输出到 stderr 供排查
        Err(error) => {
            eprintln!("文件监听出错：{error}");
            BTreeSet::new()
        }
    }
}

fn is_change(kind: EventKind) -> bool {
    matches!(
        kind,
        EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)
    )
}

/// 规范化监听列表：同一路径只保留最后一次出现的 recursive 设置，并按路径排序
pub(crate) fn normalize_specs(specs: impl IntoIterator<Item = WatchSpec>) -> Vec<WatchSpec> {
    specs
        .into_iter()
        .map(|spec| (spec.path, spec.recursive))
        .collect::<BTreeMap<_, _>>()
        .into_iter()
        .map(|(path, recursive)| WatchSpec { path, recursive })
        .collect()
}

/// 两个监听集合是否等价：只看 (目录, 是否递归) 的组合，与顺序、重复无关
pub(crate) fn same_specs(current: &[WatchSpec], next: &[WatchSpec]) -> bool {
    normalize_specs(current.iter().cloned()) == normalize_specs(next.iter().cloned())
}
