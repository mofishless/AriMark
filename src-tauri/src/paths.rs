//! 路径解析与规范化。
//!
//! 采用「解析而非校验」：前端传来的字符串一经解析就得到类型化、已规范化的路径，
//! 之后的代码只面对类别明确的值，不需要（也无法）反复校验。
//!
//! 这里的函数都是不依赖 Tauri 的普通函数，便于直接测试。

use std::ffi::{OsStr, OsString};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::error::{AppError, ErrorCode, IoResultExt};

/// Markdown 文件可用的扩展名（ASCII，比较时不区分大小写）
const MARKDOWN_EXTENSIONS: [&str; 2] = ["md", "markdown"];

/// 临时文件名中最多保留的原文件名字符数，避免原名接近上限时超出文件系统的长度限制
const TEMP_NAME_KEEP: usize = 64;

/// 临时文件序号：保证同一进程内先后生成的临时文件名互不相同
static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

/// 已规范化的绝对路径：符号链接、`.`、`..` 都已解析，Windows 上不带 `\\?\` 前缀。
/// 只能通过本模块的解析函数或 `NormalizedPath` 自身的方法得到。
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) struct NormalizedPath(PathBuf);

impl NormalizedPath {
    pub(crate) fn as_path(&self) -> &Path {
        &self.0
    }

    pub(crate) fn into_path_buf(self) -> PathBuf {
        self.0
    }

    /// 末尾的文件名
    pub(crate) fn file_name(&self) -> Option<&OsStr> {
        self.0.file_name()
    }

    /// 上一级目录（规范路径的父目录仍然是规范路径）
    pub(crate) fn parent(&self) -> Option<Self> {
        self.0.parent().map(|parent| Self(parent.to_path_buf()))
    }

    /// 转成发给前端的字符串；极少数非 UTF-8 路径会出现替换字符，但不能因此失败
    pub(crate) fn to_text(&self) -> String {
        text(&self.0)
    }
}

/// 已存在的路径及其类别
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ExistingPath {
    File(NormalizedPath),
    Directory(NormalizedPath),
    /// 既不是普通文件也不是目录（设备文件等）
    Other(NormalizedPath),
}

/// 写入目标：已规范化，并记下了所在目录与当前是否已存在
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DocumentTarget {
    path: PathBuf,
    directory: NormalizedPath,
    exists: bool,
}

impl DocumentTarget {
    /// 目标的完整路径（目标可以尚不存在）
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    /// 目标所在目录：临时文件写在这里，也用于授权 asset protocol scope
    pub(crate) fn directory(&self) -> &NormalizedPath {
        &self.directory
    }

    /// 目标当前已存在时的路径；不存在时为 None
    pub(crate) fn existing(&self) -> Option<&Path> {
        self.exists.then_some(self.path.as_path())
    }

    fn existing_markdown(path: NormalizedPath) -> Result<Self, AppError> {
        let directory = path.parent().ok_or_else(AppError::invalid_path)?;
        Ok(Self {
            path: path.into_path_buf(),
            directory,
            exists: true,
        })
    }

    /// 目标尚不存在：解析所在目录，再拼上文件名
    fn missing(input: &Path) -> Result<Self, AppError> {
        let (parent, file_name) = match (input.parent(), input.file_name()) {
            (Some(parent), Some(file_name)) => (parent, file_name),
            _ => return Err(AppError::invalid_path()),
        };
        if !is_markdown_name(file_name) {
            return Err(AppError::unsupported_type());
        }
        let directory = resolve_parent_directory(parent)?;
        Ok(Self {
            // 用规范化后的目录拼路径，保证目标路径同样是规范路径
            path: directory.as_path().join(file_name),
            directory,
            exists: false,
        })
    }
}

/// 校验路径是合法的绝对路径
fn ensure_absolute(path: &Path) -> Result<(), AppError> {
    let has_nul = path.as_os_str().as_encoded_bytes().contains(&0);
    if path.is_absolute() && !has_nul {
        Ok(())
    } else {
        Err(AppError::invalid_path())
    }
}

/// 把前端传入的字符串解析为绝对路径（尚未规范化）
pub(crate) fn parse_absolute(input: &str) -> Result<PathBuf, AppError> {
    ensure_absolute(Path::new(input)).map(|()| Path::new(input).to_path_buf())
}

/// 解析一个已存在的路径：规范化并确定类别
pub(crate) fn resolve_existing(input: &Path) -> Result<ExistingPath, AppError> {
    ensure_absolute(input)?;
    let path = dunce::canonicalize(input).context("解析路径")?;
    let metadata = fs::metadata(&path).context("读取路径信息")?;
    let path = NormalizedPath(path);
    Ok(match (metadata.is_dir(), metadata.is_file()) {
        (true, _) => ExistingPath::Directory(path),
        (false, true) => ExistingPath::File(path),
        (false, false) => ExistingPath::Other(path),
    })
}

/// 解析一个必须已存在的目录；不存在时报 notFound
pub(crate) fn resolve_directory(input: &Path) -> Result<NormalizedPath, AppError> {
    match resolve_existing(input)? {
        ExistingPath::Directory(path) => Ok(path),
        _ => Err(AppError::not_directory()),
    }
}

/// 解析新文件所在的目录：父目录不存在或不是目录，都按「期望目录」报 notDirectory
fn resolve_parent_directory(input: &Path) -> Result<NormalizedPath, AppError> {
    match resolve_existing(input) {
        Ok(ExistingPath::Directory(path)) => Ok(path),
        Ok(_)
        | Err(AppError {
            code: ErrorCode::NotFound,
            ..
        }) => Err(AppError::not_directory()),
        Err(error) => Err(error),
    }
}

/// 解析要读取的 Markdown 文档：必须已存在、是普通文件、扩展名合规
pub(crate) fn resolve_markdown_file(input: &Path) -> Result<NormalizedPath, AppError> {
    match resolve_existing(input)? {
        ExistingPath::File(path) => ensure_markdown(path),
        ExistingPath::Directory(_) => Err(AppError::is_directory()),
        ExistingPath::Other(_) => Err(AppError::unsupported_type()),
    }
}

/// 解析写入目标。目标允许不存在，但所在目录必须已存在；已存在时必须是普通 Markdown 文件
pub(crate) fn resolve_document_target(input: &Path) -> Result<DocumentTarget, AppError> {
    match resolve_existing(input) {
        Ok(ExistingPath::File(path)) => {
            ensure_markdown(path).and_then(DocumentTarget::existing_markdown)
        }
        Ok(ExistingPath::Directory(_)) => Err(AppError::is_directory()),
        Ok(ExistingPath::Other(_)) => Err(AppError::unsupported_type()),
        // 目标不存在：退而解析「所在目录 + 文件名」
        Err(error) if error.code == ErrorCode::NotFound => DocumentTarget::missing(input),
        Err(error) => Err(error),
    }
}

fn ensure_markdown(path: NormalizedPath) -> Result<NormalizedPath, AppError> {
    if path.file_name().is_some_and(is_markdown_name) {
        Ok(path)
    } else {
        Err(AppError::unsupported_type())
    }
}

/// 文件名（或完整路径）是否以 Markdown 扩展名结尾
fn is_markdown_name(name: &OsStr) -> bool {
    has_markdown_extension(Path::new(name))
}

/// 扩展名是否为 `md` / `markdown`（不区分大小写）
pub(crate) fn has_markdown_extension(path: &Path) -> bool {
    path.extension().is_some_and(|extension| {
        MARKDOWN_EXTENSIONS.iter().any(|known| {
            extension
                .as_encoded_bytes()
                .eq_ignore_ascii_case(known.as_bytes())
        })
    })
}

/// 临时文件名：`.<原文件名>.<序列号>.tmp`。
/// 以 `.` 开头使其不进入工作区树，以 `.tmp` 结尾使其不会被当成 Markdown 文档
pub(crate) fn temp_file_name(file_name: &OsStr, nonce: &str) -> OsString {
    let kept: String = file_name
        .to_string_lossy()
        .chars()
        .take(TEMP_NAME_KEEP)
        .collect();
    let mut name = OsString::from(".");
    name.push(kept);
    name.push(".");
    name.push(nonce);
    name.push(".tmp");
    name
}

/// 临时文件名的序列号：进程号保证不同进程不撞名，自增序号保证同一进程内不撞名
pub(crate) fn next_temp_nonce() -> String {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    format!("{:x}{sequence:x}", std::process::id())
}

/// 文件名或路径转成发给前端的字符串；非 UTF-8 时会出现替换字符，但不能因此失败
pub(crate) fn text(value: impl AsRef<OsStr>) -> String {
    value.as_ref().to_string_lossy().into_owned()
}
