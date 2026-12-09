//! 原子写入：先把内容写进同目录的临时文件并落盘，再用 rename 替换目标。
//!
//! 这样读者要么看到旧内容、要么看到完整的新内容，不会读到写了一半的文件。

use std::ffi::OsStr;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use crate::error::{AppError, IoResultExt};
use crate::paths::{next_temp_nonce, temp_file_name};
use crate::retry::retry_on_sharing_violation;

/// 同名临时文件已存在（上次异常退出的残留等）时，换名重试的次数
const TEMP_NAME_ATTEMPTS: usize = 3;

/// 把 `fill` 写入的内容原子地落到 `target`。
/// `target_exists` 表示目标当前是否已存在。
/// 替换前调用 `verify` 核对原版本；创建时确保不会覆盖同时创建的文件。
pub(crate) fn write_atomically(
    target: &Path,
    target_exists: bool,
    fill: impl FnOnce(&mut File) -> io::Result<()>,
    verify: impl Fn() -> Result<(), AppError>,
) -> Result<Metadata, AppError> {
    let file_name = target.file_name().ok_or_else(AppError::invalid_path)?;
    let directory = target.parent().ok_or_else(AppError::invalid_path)?;
    let (temp_path, file) = create_temp_file(directory, file_name)?;
    // `file` 的所有权交给 write_and_replace：无论成败，句柄都会在它返回前关闭，
    // 之后的清理不会遇到自己还占着临时文件的情况
    write_and_replace(file, &temp_path, target, target_exists, fill, verify)
        .map_err(|error| discard_temp_file(&temp_path, error))
}

/// 在目标所在目录创建一个独占的新文件，文件名带进程号与序号；撞名时换一个再试
fn create_temp_file(directory: &Path, file_name: &OsStr) -> Result<(PathBuf, File), AppError> {
    for _ in 0..TEMP_NAME_ATTEMPTS {
        let path = directory.join(temp_file_name(file_name, &next_temp_nonce()));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => return Ok((path, file)),
            // 撞上了残留的临时文件：换一个名字
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(AppError::from_io(&error).context("创建临时文件")),
        }
    }
    Err(AppError::io("无法创建临时文件，同名文件过多"))
}

/// 写入并替换。`file` 归本函数所有，返回前一定会关闭
fn write_and_replace(
    mut file: File,
    temp_path: &Path,
    target: &Path,
    target_exists: bool,
    fill: impl FnOnce(&mut File) -> io::Result<()>,
    verify: impl Fn() -> Result<(), AppError>,
) -> Result<Metadata, AppError> {
    inherit_permissions(target, target_exists, temp_path)?;
    fill(&mut file).context("写入文件内容")?;
    file.sync_all().context("把文件内容同步到磁盘")?;
    let metadata = file.metadata().context("读取保存结果")?;
    drop(file);
    if target_exists {
        // 仅重试重命名的共享冲突；每次重试都重新核对原文件版本。
        retry_on_sharing_violation(|| match verify() {
            Ok(()) => fs::rename(temp_path, target).map(Ok),
            Err(error) => Ok(Err(error)),
        })
        .context("替换目标文件")??;
    } else {
        persist_new_file(temp_path, target)?;
    }
    Ok(metadata)
}

fn persist_new_file(temp_path: &Path, target: &Path) -> Result<(), AppError> {
    let temp = tempfile::TempPath::try_from_path(temp_path).context("准备重新创建文档")?;
    temp.persist_noclobber(target).map_err(|error| {
        if error.error.kind() == io::ErrorKind::AlreadyExists {
            AppError::document_changed()
        } else {
            AppError::from_io(&error.error).context("重新创建文档")
        }
    })
}

/// 删除残留的临时文件，再返回原始错误；删除失败时把原因附在错误信息里
fn discard_temp_file(temp_path: &Path, error: AppError) -> AppError {
    match fs::remove_file(temp_path) {
        Ok(()) => error,
        Err(cleanup) if cleanup.kind() == io::ErrorKind::NotFound => error,
        Err(cleanup) => AppError {
            code: error.code,
            message: format!("{}（清理临时文件也失败：{cleanup}）", error.message),
        },
    }
}

/// unix 下 rename 替换后留下来的是临时文件的属主与权限，
/// 所以先把原文件的权限位复制过去，避免原本收紧过的文件被放宽。
#[cfg(unix)]
fn inherit_permissions(
    target: &Path,
    target_exists: bool,
    temp_path: &Path,
) -> Result<(), AppError> {
    use std::os::unix::fs::PermissionsExt;

    if !target_exists {
        return Ok(());
    }
    let mode = fs::metadata(target)
        .context("读取原文件权限")?
        .permissions()
        .mode()
        & 0o777;
    fs::set_permissions(temp_path, fs::Permissions::from_mode(mode)).context("复制原文件权限")
}

/// Windows 不做权限复制：只读目标已由调用方提前拒绝，rename 本身也会因此失败。
#[cfg(not(unix))]
fn inherit_permissions(
    _target: &Path,
    _target_exists: bool,
    _temp_path: &Path,
) -> Result<(), AppError> {
    Ok(())
}
