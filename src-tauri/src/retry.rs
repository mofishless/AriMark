//! 针对瞬时失败的有限重试。

use std::io;
use std::thread;
use std::time::Duration;

use crate::error::is_sharing_violation;

/// Windows 共享冲突的最大重试次数
const SHARING_VIOLATION_RETRIES: usize = 3;

/// 每次重试之间的间隔：占用方（杀毒软件、索引器、其他编辑器）通常几十毫秒内就会放手
const SHARING_VIOLATION_RETRY_DELAY: Duration = Duration::from_millis(30);

/// 执行一个可能遇到 Windows 共享冲突的操作（文件被其他程序短暂占用）：
/// 遇到共享冲突时间隔 30ms 重试，最多重试 3 次；其余错误立即返回。
pub(crate) fn retry_on_sharing_violation<T>(
    attempt: impl FnMut() -> io::Result<T>,
) -> io::Result<T> {
    retry(
        SHARING_VIOLATION_RETRIES,
        SHARING_VIOLATION_RETRY_DELAY,
        is_sharing_violation,
        attempt,
    )
}

/// 执行 `attempt`：只要错误被 `should_retry` 认定为瞬时错误，就最多重试 `limit` 次，每次间隔 `delay`
pub(crate) fn retry<T>(
    limit: usize,
    delay: Duration,
    should_retry: impl Fn(&io::Error) -> bool,
    mut attempt: impl FnMut() -> io::Result<T>,
) -> io::Result<T> {
    let mut remaining = limit;
    loop {
        match attempt() {
            Ok(value) => return Ok(value),
            Err(error) if remaining > 0 && should_retry(&error) => {
                remaining -= 1;
                thread::sleep(delay);
            }
            Err(error) => return Err(error),
        }
    }
}
