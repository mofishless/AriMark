//! 有限重试逻辑的测试。

use std::io;
use std::time::Duration;

use crate::retry::retry;

/// 恒为 true / 恒为 false 的判定函数
fn always(_: &io::Error) -> bool {
    true
}

fn never(_: &io::Error) -> bool {
    false
}

#[test]
fn returns_immediately_on_success() {
    let attempts = std::cell::Cell::new(0);
    let value = retry(3, Duration::ZERO, always, || {
        attempts.set(attempts.get() + 1);
        Ok::<_, io::Error>(42)
    })
    .expect("应成功");
    assert_eq!(value, 42);
    assert_eq!(attempts.get(), 1);
}

#[test]
fn retries_recognized_errors_up_to_the_limit() {
    let attempts = std::cell::Cell::new(0);
    let error = retry(3, Duration::ZERO, always, || {
        attempts.set(attempts.get() + 1);
        Err::<(), _>(io::Error::other("busy"))
    })
    .expect_err("应失败");
    assert_eq!(attempts.get(), 4, "首次尝试 + 3 次重试");
    assert_eq!(error.to_string(), "busy");
}

#[test]
fn succeeds_after_a_transient_failure() {
    let attempts = std::cell::Cell::new(0);
    let value = retry(3, Duration::ZERO, always, || {
        let count = attempts.get() + 1;
        attempts.set(count);
        if count < 3 {
            Err(io::Error::other("busy"))
        } else {
            Ok("content")
        }
    })
    .expect("第三次应成功");
    assert_eq!(value, "content");
    assert_eq!(attempts.get(), 3);
}

#[test]
fn does_not_retry_unrecognized_errors() {
    let attempts = std::cell::Cell::new(0);
    let error = retry(3, Duration::ZERO, never, || {
        attempts.set(attempts.get() + 1);
        Err::<(), _>(io::Error::other("fatal"))
    })
    .expect_err("应失败");
    assert_eq!(attempts.get(), 1);
    assert_eq!(error.to_string(), "fatal");
}

#[test]
fn zero_limit_means_a_single_attempt() {
    let attempts = std::cell::Cell::new(0);
    assert!(
        retry(0, Duration::ZERO, always, || {
            attempts.set(attempts.get() + 1);
            Err::<(), _>(io::Error::other("busy"))
        })
        .is_err()
    );
    assert_eq!(attempts.get(), 1);
}

#[cfg(windows)]
#[test]
fn sharing_violations_are_retried_before_giving_up() {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use std::sync::mpsc;
    use std::time::Instant;

    use super::{scratch_dir, write};
    use crate::retry::retry_on_sharing_violation;

    // 以完全独占的方式持有文件：其他句柄连读都打不开（Win32 错误码 32）
    let dir = scratch_dir();
    let path = write(&dir.path().join("a.md"), "content");
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&path)
        .expect("独占打开");

    let started = Instant::now();
    let error = retry_on_sharing_violation(|| std::fs::read(&path)).expect_err("应失败");
    assert_eq!(error.raw_os_error(), Some(32));
    assert!(
        started.elapsed() >= Duration::from_millis(90),
        "应先重试 3 次、每次间隔 30ms 再放弃"
    );
    drop(lock);

    // 短暂占用：占用解除后应当读到内容
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&path)
        .expect("独占打开");
    let (released, done) = mpsc::channel();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(40));
        drop(lock);
        released.send(()).expect("通知解除");
    });
    let bytes = retry_on_sharing_violation(|| std::fs::read(&path)).expect("重试后应成功");
    assert_eq!(bytes, b"content");
    done.recv_timeout(Duration::from_secs(5))
        .expect("占用线程应结束");
}
