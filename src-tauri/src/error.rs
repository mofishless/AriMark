//! 应用级错误。
//!
//! 所有命令统一返回 `Result<T, AppError>`，序列化后的形态固定为
//! `{ "code": "<camelCase>", "message": "<面向用户的中文说明>" }`。
//!
//! 这里用「错误码 + 消息」的结构体而不是 serde 的 tag/content 枚举：
//! adjacently tagged 枚举的单元变体序列化时不会输出 `message`，
//! 前端按契约读取 `err.message` 会得到 undefined。

use std::io;

/// 契约约定的错误码
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ErrorCode {
    /// 不是绝对路径，或路径不合法
    InvalidPath,
    /// 文件或目录不存在
    NotFound,
    /// 不是 Markdown 文件（.md / .markdown）
    UnsupportedType,
    /// 期望文件，实际是目录
    IsDirectory,
    /// 期望目录，实际不是
    NotDirectory,
    /// 文件不是 UTF-8 编码
    NotUtf8,
    /// 超过大小上限
    TooLarge,
    /// 目录条目超过上限
    TooManyEntries,
    /// 权限不足、文件只读、被其他程序占用
    PermissionDenied,
    /// 磁盘内容与此次保存预期的版本不一致
    DocumentChanged,
    /// 其他 IO 错误
    Io,
}

/// 所有命令统一的错误类型
#[derive(Debug, thiserror::Error, serde::Serialize)]
#[error("{message}")]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppError {
    pub(crate) code: ErrorCode,
    pub(crate) message: String,
}

impl AppError {
    pub(crate) fn invalid_path() -> Self {
        Self::new(
            ErrorCode::InvalidPath,
            "路径无效：请使用完整的绝对路径，并检查文件名是否合法",
        )
    }

    pub(crate) fn not_found() -> Self {
        Self::new(ErrorCode::NotFound, "文件或目录不存在")
    }

    pub(crate) fn unsupported_type() -> Self {
        Self::new(
            ErrorCode::UnsupportedType,
            "不是 Markdown 文件：仅支持 .md 和 .markdown",
        )
    }

    pub(crate) fn is_directory() -> Self {
        Self::new(ErrorCode::IsDirectory, "目标是一个目录，而不是文件")
    }

    pub(crate) fn not_directory() -> Self {
        Self::new(ErrorCode::NotDirectory, "目标不是已存在的目录")
    }

    pub(crate) fn not_utf8() -> Self {
        Self::new(ErrorCode::NotUtf8, "文件不是 UTF-8 编码，无法读取")
    }

    pub(crate) fn too_large(size: u64, limit: u64) -> Self {
        Self::new(
            ErrorCode::TooLarge,
            format!(
                "文件过大（{}），超过 {} 的上限",
                describe_size(size),
                describe_size(limit)
            ),
        )
    }

    pub(crate) fn too_many_entries(limit: usize) -> Self {
        Self::new(
            ErrorCode::TooManyEntries,
            format!("目录条目超过 {limit} 个的上限，请选择更小的目录"),
        )
    }

    pub(crate) fn permission_denied() -> Self {
        Self::new(
            ErrorCode::PermissionDenied,
            "没有访问权限：文件可能为只读，或正被其他程序占用",
        )
    }

    pub(crate) fn document_changed() -> Self {
        Self::new(
            ErrorCode::DocumentChanged,
            "磁盘上的文件已变动，未覆盖该文件",
        )
    }

    /// 其他 IO 错误：`detail` 通常是系统错误文本
    pub(crate) fn io(detail: impl std::fmt::Display) -> Self {
        Self::new(ErrorCode::Io, detail.to_string())
    }

    fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    /// 把系统 IO 错误归到契约定义的错误码。
    /// 与上下文相关的语义（例如写入时父目录缺失应报 notDirectory）由调用点自行给出，不在这里猜测。
    pub(crate) fn from_io(error: &io::Error) -> Self {
        match error.kind() {
            io::ErrorKind::NotFound => Self::not_found(),
            io::ErrorKind::PermissionDenied => Self::permission_denied(),
            io::ErrorKind::IsADirectory => Self::is_directory(),
            io::ErrorKind::NotADirectory => Self::not_directory(),
            // 系统认为文件名或目录名本身不合法
            io::ErrorKind::InvalidFilename => Self::invalid_path(),
            _ if is_sharing_violation(error) => Self::permission_denied(),
            _ => Self::io(error),
        }
    }

    /// 补充出错时正在做的操作（如「读取文件内容」），便于用户和日志定位
    pub(crate) fn context(mut self, action: &str) -> Self {
        self.message = format!("{action}失败：{}", self.message);
        self
    }
}

impl From<io::Error> for AppError {
    fn from(error: io::Error) -> Self {
        Self::from_io(&error)
    }
}

impl From<tauri::Error> for AppError {
    fn from(error: tauri::Error) -> Self {
        Self::io(error)
    }
}

impl From<notify::Error> for AppError {
    fn from(error: notify::Error) -> Self {
        match error.kind {
            notify::ErrorKind::PathNotFound => Self::not_found(),
            notify::ErrorKind::Io(error) => Self::from(error),
            _ => Self::io(error),
        }
    }
}

/// 是否为 Windows 的共享冲突 / 锁冲突（ERROR_SHARING_VIOLATION = 32、ERROR_LOCK_VIOLATION = 33）。
///
/// std 没有给这两个错误码分配合适的 `ErrorKind`，只能按原始错误码判断；
/// 而 32、33 在 unix 上是无关的 errno，所以只在 Windows 上生效。
pub(crate) fn is_sharing_violation(error: &io::Error) -> bool {
    cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33))
}

/// 给 `io::Result` 补充出错时正在做的操作
pub(crate) trait IoResultExt<T> {
    fn context(self, action: &str) -> Result<T, AppError>;
}

impl<T> IoResultExt<T> for io::Result<T> {
    fn context(self, action: &str) -> Result<T, AppError> {
        self.map_err(|error| AppError::from(error).context(action))
    }
}

/// 以适合展示的单位格式化文件大小
fn describe_size(bytes: u64) -> String {
    const KIB: u64 = 1024;
    const MIB: u64 = 1024 * 1024;
    if bytes >= MIB {
        format!("{:.1} MiB", bytes as f64 / MIB as f64)
    } else if bytes >= KIB {
        format!("{:.1} KiB", bytes as f64 / KIB as f64)
    } else {
        format!("{bytes} 字节")
    }
}
