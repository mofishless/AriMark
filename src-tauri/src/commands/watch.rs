//! 文件监听命令：校验入参，并整体替换监听集合。
//!
//! `WatchState::apply` 是不依赖 `AppHandle` 的普通函数（sink 可注入），
//! `#[tauri::command]` 只负责把 sink 接到 Tauri 事件上。

use std::path::Path;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::error::AppError;
use crate::paths::{parse_absolute, resolve_directory};
use crate::watcher::{COALESCE_WINDOW, Sink, WatchManager, WatchSpec, normalize_specs};

/// 发给前端的事件名
const FS_CHANGE_EVENT: &str = "fs-change";

/// `fs-change` 事件的载荷
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct FsChange {
    /// 受影响条目的绝对路径（notify 原样给出，未额外规范化）
    pub(crate) path: String,
}

/// `set_watches` 的入参
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct WatchRequest {
    pub(crate) path: String,
    pub(crate) recursive: bool,
}

/// Tauri 托管的状态：当前的监听集合
#[derive(Default)]
pub(crate) struct WatchState {
    /// 首次真正需要监听时才启动去重线程
    manager: Mutex<Option<WatchManager>>,
}

impl WatchState {
    /// 应用新的监听集合（语义见 `WatchManager::replace`）。
    /// 互斥锁保证并发的调用严格串行，最后一次成功的调用生效。
    pub(crate) fn apply(&self, watches: &[WatchRequest], sink: Sink) -> Result<(), AppError> {
        let specs = normalize_specs(resolve_specs(watches)?);
        let mut manager = self
            .manager
            .lock()
            .map_err(|_| AppError::io("监听器状态锁已损坏"))?;
        if manager.is_none() && !specs.is_empty() {
            *manager = Some(WatchManager::start(COALESCE_WINDOW, sink)?);
        }
        match manager.as_mut() {
            Some(manager) => manager.replace(specs),
            // 空集合且从未监听过：无事可做
            None => Ok(()),
        }
    }
}

/// 校验并解析监听请求：每个路径必须是已存在的目录。
/// 事件路径以监听根为基准原样回报，所以根必须先规范化成绝对路径
fn resolve_specs(watches: &[WatchRequest]) -> Result<Vec<WatchSpec>, AppError> {
    watches
        .iter()
        .map(|watch| {
            let WatchRequest { path, recursive } = watch;
            let path = parse_absolute(path)?;
            Ok(WatchSpec {
                path: resolve_directory(&path)?.into_path_buf(),
                recursive: *recursive,
            })
        })
        .collect()
}

/// 把变化的路径作为 `fs-change` 事件发给前端。
/// 发出失败只会丢掉一次刷新提示，且无从向上传播，因此写入 stderr 供排查
fn emit_fs_change(app: &AppHandle, path: &Path) {
    let payload = FsChange {
        path: path.to_string_lossy().into_owned(),
    };
    if let Err(error) = app.emit(FS_CHANGE_EVENT, payload) {
        eprintln!("发送 {FS_CHANGE_EVENT} 事件失败：{error}");
    }
}

/// 整体替换监听集合：空数组表示停止全部监听
#[tauri::command]
pub(crate) async fn set_watches(
    app: AppHandle,
    state: State<'_, WatchState>,
    watches: Vec<WatchRequest>,
) -> Result<(), AppError> {
    let sink: Sink = Arc::new(move |path| emit_fs_change(&app, path));
    state.apply(&watches, sink)
}
