use tauri::AppHandle;

#[cfg(windows)]
use std::{env, ffi::OsStr, path::Path, sync::Mutex};
#[cfg(windows)]
use tauri::{Emitter, Manager};

#[cfg(windows)]
use crate::paths::{has_markdown_extension, parse_absolute};

#[cfg(windows)]
pub(crate) struct PendingOpenPath(Mutex<Option<String>>);

#[cfg(windows)]
impl PendingOpenPath {
    pub(crate) fn from_startup_args() -> Self {
        Self(Mutex::new(markdown_argument(
            env::args_os().skip(1),
            env::current_dir().ok().as_deref(),
        )))
    }
}

#[cfg(windows)]
fn markdown_argument(
    arguments: impl IntoIterator<Item = impl AsRef<OsStr>>,
    cwd: Option<&Path>,
) -> Option<String> {
    arguments.into_iter().find_map(|argument| {
        let argument = Path::new(argument.as_ref());
        if !has_markdown_extension(argument) {
            return None;
        }
        let path = if argument.is_absolute() {
            argument.to_path_buf()
        } else {
            cwd?.join(argument)
        };
        let path = path.to_str()?;
        parse_absolute(path).ok().map(|_| path.to_owned())
    })
}

#[cfg(windows)]
pub(crate) fn forward(app: &AppHandle, arguments: Vec<String>, cwd: String) {
    if let Some(path) = markdown_argument(arguments.into_iter().skip(1), Some(Path::new(&cwd))) {
        let pending = app.state::<PendingOpenPath>();
        if let Ok(mut slot) = pending.0.lock() {
            *slot = Some(path);
        }
        if let Err(error) = app.emit_to("main", "system-open", ()) {
            eprintln!("通知系统文件打开请求失败：{error}");
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub(crate) fn take_system_open_path(app: AppHandle) -> Option<String> {
    #[cfg(windows)]
    {
        let pending = app.state::<PendingOpenPath>();
        pending.0.lock().ok()?.take()
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        None
    }
}
