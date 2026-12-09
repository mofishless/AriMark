//! 核心逻辑的单元 / 集成测试。
//!
//! 这里直接调用 `pub(crate)` 的普通函数，不需要 Tauri 运行时；
//! 涉及真实文件系统与 notify 后端的用例都跑在 `tempfile` 临时目录里。

mod coalesce;
mod document;
mod error;
mod navigation;
mod paths;
mod retry;
mod watch;
mod workspace;
mod workspace_tree;

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use tempfile::{TempDir, tempdir};

use crate::commands::workspace::FileEntry;
use crate::error::{AppError, ErrorCode};
use crate::watcher::WatchSpec;

/// 等待文件系统事件的上限：正常情况下远小于此值
const EVENT_TIMEOUT: Duration = Duration::from_secs(5);

/// 期望「没有事件」时至少观察这么久（远大于去重时间窗）
const SILENCE: Duration = Duration::from_millis(700);

/// 新建一个临时目录
fn scratch_dir() -> TempDir {
    tempdir().expect("创建临时目录")
}

/// 规范化路径。macOS 的临时目录位于 /var/...，规范路径是 /private/var/...，
/// 所以凡是与实现返回的路径比较的期望值都必须先规范化
fn canonical(path: &Path) -> PathBuf {
    dunce::canonicalize(path).expect("临时目录内的路径应能规范化")
}

/// 断言结果是指定的错误码，并返回该错误供进一步检查
fn expect_code<T: std::fmt::Debug>(result: Result<T, AppError>, code: ErrorCode) -> AppError {
    let error = result.expect_err("应当失败");
    assert_eq!(error.code, code, "错误信息：{}", error.message);
    error
}

/// 把文件写进指定路径（父目录不存在时一并创建），返回该路径
fn write(path: &Path, contents: impl AsRef<[u8]>) -> PathBuf {
    let parent = path.parent().expect("路径应有父目录");
    fs::create_dir_all(parent).expect("创建父目录");
    fs::write(path, contents).expect("写入文件");
    path.to_path_buf()
}

/// 目录直接子条目的名字，按名字排序
fn entry_names(directory: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(directory)
        .expect("读取目录")
        .map(|entry| {
            entry
                .expect("目录条目")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    names.sort();
    names
}

/// 把文件 mtime 设成 1970-01-02，用来区分「旧时间戳」与写入时新生成的时间戳
fn make_old(path: &Path) {
    File::options()
        .write(true)
        .open(path)
        .expect("打开文件")
        .set_modified(UNIX_EPOCH + Duration::from_secs(86_400))
        .expect("设置修改时间");
}

/// 把文件 mtime 设成指定的 Unix 毫秒时间戳
fn set_modified_ms(path: &Path, millis: u64) {
    File::options()
        .write(true)
        .open(path)
        .expect("打开文件")
        .set_modified(UNIX_EPOCH + Duration::from_millis(millis))
        .expect("设置修改时间");
}

/// 切换文件的只读标记
fn set_readonly(path: &Path, readonly: bool) {
    let mut permissions = fs::metadata(path).expect("读取权限").permissions();
    permissions.set_readonly(readonly);
    fs::set_permissions(path, permissions).expect("设置权限");
}

/// 让系统拒绝列出 `directory` 的内容（读取属性等其余访问照旧）；系统不支持时返回 false
fn deny_listing(directory: &Path) -> bool {
    #[cfg(windows)]
    {
        // RD = 列出目录内容
        run_icacls(directory, "/deny", "*S-1-1-0:(RD)")
    }
    #[cfg(unix)]
    {
        set_mode(directory, 0o111)
    }
}

/// 让系统完全拒绝访问 `directory`；系统不支持时返回 false
fn deny_access(directory: &Path) -> bool {
    #[cfg(windows)]
    {
        // F = 完全访问
        run_icacls(directory, "/deny", "*S-1-1-0:(F)")
    }
    #[cfg(unix)]
    {
        set_mode(directory, 0o000)
    }
}

/// 撤销 `deny_listing` / `deny_access`，让临时目录能被清理
fn allow_listing(directory: &Path) {
    #[cfg(windows)]
    {
        run_icacls(directory, "/remove:d", "*S-1-1-0");
    }
    #[cfg(unix)]
    {
        set_mode(directory, 0o755);
    }
}

/// 用 icacls 给目录加上或移除针对「所有人」的访问控制项，返回命令是否成功
#[cfg(windows)]
fn run_icacls(directory: &Path, option: &str, ace: &str) -> bool {
    std::process::Command::new("icacls")
        .arg(directory)
        .arg(option)
        .arg(ace)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// unix 下设置目录的权限位，返回是否成功
#[cfg(unix)]
fn set_mode(directory: &Path, mode: u32) -> bool {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(directory, fs::Permissions::from_mode(mode)).is_ok()
}

/// 一层工作区条目的名字
fn names(entries: &[FileEntry]) -> Vec<&str> {
    entries.iter().map(|entry| entry.name.as_str()).collect()
}

/// 一条监听：目录 + 是否递归
fn watch_spec(path: &Path, recursive: bool) -> WatchSpec {
    WatchSpec {
        path: path.to_path_buf(),
        recursive,
    }
}
