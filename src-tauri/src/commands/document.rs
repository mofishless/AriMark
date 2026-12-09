//! 文档的读取与写入。
//!
//! `load` / `save` 是不依赖 Tauri 的普通函数；下面两个 `#[tauri::command]` 只做薄封装，
//! 负责在成功后授权 asset protocol scope。

use std::fs::{self, File, Metadata};
use std::io::{self, Read, Write};
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::allow_assets;
use crate::atomic_write::write_atomically;
use crate::error::{AppError, ErrorCode, IoResultExt};
use crate::paths::{
    DocumentTarget, NormalizedPath, resolve_document_target, resolve_markdown_file, text,
};
use crate::retry::retry_on_sharing_violation;

/// 单个文档允许的最大字节数（10 MiB）
pub(crate) const MAX_DOCUMENT_BYTES: u64 = 10 * 1024 * 1024;

/// `read_document` 的返回值
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocumentSnapshot {
    /// 规范化后的绝对路径
    pub(crate) path: String,
    /// 带扩展名的文件名
    pub(crate) name: String,
    /// 文件内容；BOM（如果有）原样保留
    pub(crate) text: String,
    /// 修改时间，Unix 毫秒时间戳
    pub(crate) modified_at: u64,
    /// 文件字节数
    pub(crate) size: u64,
    /// 文件原始字节的 SHA-256：不受文件时间精度影响
    pub(crate) revision: String,
}

/// `write_document` 的返回值
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocumentMeta {
    pub(crate) path: String,
    pub(crate) modified_at: u64,
    pub(crate) size: u64,
    pub(crate) revision: String,
}

/// 读取结果：快照，以及文档所在目录（命令层据此授权 asset protocol scope）
#[derive(Debug)]
pub(crate) struct LoadedDocument {
    pub(crate) snapshot: DocumentSnapshot,
    pub(crate) directory: NormalizedPath,
}

/// 保存结果：元信息，以及文档所在目录
#[derive(Debug)]
pub(crate) struct SavedDocument {
    pub(crate) meta: DocumentMeta,
    pub(crate) directory: NormalizedPath,
}

/// 读取 Markdown 文档：解析路径 → 限长读取 → UTF-8 解码
pub(crate) fn load(path: &Path, max_bytes: u64) -> Result<LoadedDocument, AppError> {
    let path = resolve_markdown_file(path)?;
    let file = path.as_path();
    let metadata = fs::metadata(file).context("读取文件信息")?;
    let bytes = read_bytes(file, max_bytes)?;
    let name = path.file_name().ok_or_else(AppError::invalid_path)?;
    let directory = path.parent().ok_or_else(AppError::invalid_path)?;
    let snapshot = DocumentSnapshot {
        path: path.to_text(),
        name: text(name),
        modified_at: modified_millis(&metadata)?,
        size: byte_length(&bytes),
        revision: revision(&bytes),
        // BOM 是合法的 UTF-8，会原样保留在 text 的开头，由前端处理
        text: String::from_utf8(bytes).map_err(|_| AppError::not_utf8())?,
    };
    Ok(LoadedDocument {
        snapshot,
        directory,
    })
}

/// 保存 Markdown 文档。只有磁盘版本符合预期时才替换；None 表示仅可重新创建。
pub(crate) fn save(
    path: &Path,
    text: &str,
    expected_revision: Option<&str>,
) -> Result<SavedDocument, AppError> {
    let target = resolve_document_target(path)?;
    let target_path = target.path();
    let target_exists = target.existing().is_some();
    if target_exists != expected_revision.is_some() {
        return Err(AppError::document_changed());
    }
    ensure_writable(&target)?;
    let bytes = text.as_bytes();
    let size = byte_length(bytes);
    ensure_within_limit(size, MAX_DOCUMENT_BYTES)?;
    let metadata = write_atomically(
        target_path,
        target_exists,
        |temp| temp.write_all(bytes),
        || verify_revision(target_path, expected_revision),
    )?;
    let meta = DocumentMeta {
        path: target_path.to_string_lossy().into_owned(),
        modified_at: modified_millis(&metadata)?,
        size,
        revision: revision(bytes),
    };
    Ok(SavedDocument {
        meta,
        directory: target.directory().clone(),
    })
}

fn revision(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// 临时文件已写好时才校验，尽量缩短校验与替换之间的时间窗口。
fn verify_revision(path: &Path, expected: Option<&str>) -> Result<(), AppError> {
    match read_bytes(path, MAX_DOCUMENT_BYTES) {
        Ok(bytes) if Some(revision(&bytes).as_str()) == expected => Ok(()),
        Ok(_) => Err(AppError::document_changed()),
        Err(error) if error.code == ErrorCode::NotFound => Err(AppError::document_changed()),
        Err(error) => Err(error),
    }
}

/// 目标只读时直接拒绝，保证两个平台行为一致：
/// Windows 上 rename 会因此失败，但 unix 的 rename 只看目录权限、会静默替换只读文件
fn ensure_writable(target: &DocumentTarget) -> Result<(), AppError> {
    let Some(existing) = target.existing() else {
        return Ok(());
    };
    let permissions = fs::metadata(existing)
        .context("读取文件权限")?
        .permissions();
    if permissions.readonly() {
        return Err(AppError::permission_denied());
    }
    Ok(())
}

/// 读取文件的全部字节；超过上限立即失败，不去读完整个文件
fn read_bytes(path: &Path, max_bytes: u64) -> Result<Vec<u8>, AppError> {
    let length = fs::metadata(path).context("读取文件大小")?.len();
    ensure_within_limit(length, max_bytes)?;
    // 文件可能在上一步之后继续增长：限制读取量，读完再按实际字节数复查。
    // 打开与读取都可能遇到共享冲突，所以把两者放在同一次尝试里一起重试
    let bytes =
        retry_on_sharing_violation(|| read_limited(path, max_bytes)).context("读取文件内容")?;
    ensure_within_limit(byte_length(&bytes), max_bytes)?;
    Ok(bytes)
}

/// 最多读取「上限 + 1」个字节，多出的 1 个字节用来判断文件是否超限
fn read_limited(path: &Path, max_bytes: u64) -> io::Result<Vec<u8>> {
    let file = File::open(path)?;
    let mut bytes = Vec::new();
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)?;
    Ok(bytes)
}

fn ensure_within_limit(size: u64, max_bytes: u64) -> Result<(), AppError> {
    if size > max_bytes {
        Err(AppError::too_large(size, max_bytes))
    } else {
        Ok(())
    }
}

fn byte_length(bytes: &[u8]) -> u64 {
    u64::try_from(bytes.len()).unwrap_or(u64::MAX)
}

/// 修改时间转为 Unix 毫秒时间戳；早于 1970 的异常时间戳按 0 处理
fn modified_millis(metadata: &Metadata) -> Result<u64, AppError> {
    let modified = metadata.modified().context("读取修改时间")?;
    let millis = modified
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis());
    Ok(u64::try_from(millis).unwrap_or(u64::MAX))
}

/// 读取文档，并授权其所在目录给 asset protocol（用于显示相对路径的图片）
#[tauri::command]
pub(crate) async fn read_document(
    app: AppHandle,
    path: &str,
) -> Result<DocumentSnapshot, AppError> {
    let document = load(Path::new(path), MAX_DOCUMENT_BYTES)?;
    allow_assets(&app, document.directory.as_path())?;
    Ok(document.snapshot)
}

/// 保存文档，并授权其所在目录给 asset protocol
#[tauri::command]
pub(crate) async fn write_document(
    app: AppHandle,
    path: &str,
    text: &str,
    expected_revision: Option<&str>,
) -> Result<DocumentMeta, AppError> {
    let document = save(Path::new(path), text, expected_revision)?;
    // 已成功写入的文件不应因图片授权失败而被报告为保存失败。
    if let Err(error) = allow_assets(&app, document.directory.as_path()) {
        eprintln!("更新文档资源范围失败：{error}");
    }
    Ok(document.meta)
}
