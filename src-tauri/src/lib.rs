//! AriMark 的 Rust 侧：文件 IO、工作区列举与文件监听，通过 Tauri command 暴露给前端。

mod atomic_write;
mod commands;
mod error;
mod navigation;
mod paths;
mod retry;
mod watcher;

#[cfg(test)]
mod tests;

use crate::commands::watch::WatchState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(navigation::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(WatchState::default())
        .invoke_handler(tauri::generate_handler![
            commands::document::read_document,
            commands::document::write_document,
            commands::workspace::list_workspace,
            commands::workspace::inspect_path,
            commands::watch::set_watches,
        ])
        .build(tauri::generate_context!());

    match app {
        Ok(app) => app.run(|_, _| {}),
        // 启动失败时窗口还不存在，只能把原因写到标准错误输出
        Err(error) => eprintln!("AriMark 无法启动：{error}"),
    }
}
