//! Tauri 命令：每个模块负责一类操作，`#[tauri::command]` 函数都只是核心逻辑上的薄封装。
//!
//! 命令一律写成 `async fn`：Tauri 中不带 async 的命令在主线程上执行，
//! 文件 IO 放在主线程会拖慢窗口响应；async 命令则跑在运行时的工作线程上。

pub(crate) mod document;
pub(crate) mod watch;
pub(crate) mod workspace;

use std::path::Path;

use tauri::{AppHandle, Manager};

use crate::error::AppError;

/// 把目录（含子目录）加入 asset protocol scope，前端才能加载文档里的相对路径图片。
/// 对话框插件只授权被选中的文件本身，所以每次读取 / 列举成功后都要补上所在目录
pub(crate) fn allow_assets(app: &AppHandle, directory: &Path) -> Result<(), AppError> {
    app.asset_protocol_scope()
        .allow_directory(directory, true)?;
    Ok(())
}
