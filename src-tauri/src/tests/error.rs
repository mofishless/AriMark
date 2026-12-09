//! `AppError` 的序列化形态与错误码映射。

use std::io;

use crate::error::{AppError, ErrorCode, IoResultExt};

/// 契约约定的全部错误码，顺序与 `error.rs` 中的定义一致
const ALL_CODES: [&str; 11] = [
    "invalidPath",
    "notFound",
    "unsupportedType",
    "isDirectory",
    "notDirectory",
    "notUtf8",
    "tooLarge",
    "tooManyEntries",
    "permissionDenied",
    "documentChanged",
    "io",
];

#[test]
fn every_error_serializes_to_camel_case_code_and_message() {
    let errors = [
        AppError::invalid_path(),
        AppError::not_found(),
        AppError::unsupported_type(),
        AppError::is_directory(),
        AppError::not_directory(),
        AppError::not_utf8(),
        AppError::too_large(11, 10),
        AppError::too_many_entries(20_000),
        AppError::permission_denied(),
        AppError::document_changed(),
        AppError::io("系统错误"),
    ];
    let codes = errors
        .iter()
        .map(|error| {
            let json = serde_json::to_value(error).expect("错误应可序列化");
            let object = json.as_object().expect("错误应序列化为对象");
            assert_eq!(object.len(), 2, "{json}");
            assert!(
                object["message"]
                    .as_str()
                    .is_some_and(|message| !message.is_empty()),
                "{json}"
            );
            object["code"].as_str().expect("code 应是字符串").to_owned()
        })
        .collect::<Vec<_>>();
    assert_eq!(codes, ALL_CODES);
}

#[test]
fn io_errors_are_classified_by_kind() {
    let cases = [
        (io::ErrorKind::NotFound, ErrorCode::NotFound),
        (io::ErrorKind::PermissionDenied, ErrorCode::PermissionDenied),
        (io::ErrorKind::IsADirectory, ErrorCode::IsDirectory),
        (io::ErrorKind::NotADirectory, ErrorCode::NotDirectory),
        (io::ErrorKind::InvalidFilename, ErrorCode::InvalidPath),
        (io::ErrorKind::Interrupted, ErrorCode::Io),
    ];
    for (kind, expected) in cases {
        let error = AppError::from_io(&io::Error::from(kind));
        assert_eq!(error.code, expected, "{kind:?}");
    }
    let generic = AppError::from_io(&io::Error::other("boom"));
    assert_eq!(generic.code, ErrorCode::Io);
    assert!(generic.message.contains("boom"), "{}", generic.message);
}

#[test]
fn too_large_message_states_actual_size_and_limit() {
    let mib = 1024 * 1024;
    let error = AppError::too_large(12 * mib + mib / 2, 10 * mib);
    assert_eq!(error.code, ErrorCode::TooLarge);
    assert!(
        error.message.contains("12.5") && error.message.contains("10"),
        "{}",
        error.message
    );
}

#[test]
fn too_many_entries_message_states_the_limit() {
    let error = AppError::too_many_entries(20_000);
    assert_eq!(error.code, ErrorCode::TooManyEntries);
    assert!(error.message.contains("20000"), "{}", error.message);
}

#[test]
fn context_prepends_the_failed_action() {
    let error = AppError::not_found().context("读取文件");
    assert_eq!(error.code, ErrorCode::NotFound);
    assert!(
        error.message.starts_with("读取文件失败："),
        "{}",
        error.message
    );
}

#[test]
fn io_results_can_add_context() {
    let failure: io::Result<()> = Err(io::Error::from(io::ErrorKind::NotFound));
    let error = failure.context("读取文件").expect_err("应失败");
    assert_eq!(error.code, ErrorCode::NotFound);
    assert!(
        error.message.starts_with("读取文件失败："),
        "{}",
        error.message
    );

    let success: io::Result<u8> = Ok(7);
    assert_eq!(success.context("读取文件").expect("应成功"), 7);
}

#[test]
fn notify_errors_map_to_contract_codes() {
    let missing = AppError::from(notify::Error::path_not_found());
    assert_eq!(missing.code, ErrorCode::NotFound);

    let denied = AppError::from(notify::Error::io(io::Error::from(
        io::ErrorKind::PermissionDenied,
    )));
    assert_eq!(denied.code, ErrorCode::PermissionDenied);

    let generic = AppError::from(notify::Error::generic("watch limit"));
    assert_eq!(generic.code, ErrorCode::Io);
    assert!(
        generic.message.contains("watch limit"),
        "{}",
        generic.message
    );
}

#[cfg(windows)]
#[test]
fn sharing_violations_are_treated_as_permission_errors() {
    // std 没有给这两个 Win32 错误码分配合适的 ErrorKind，只能按原始错误码识别
    for raw in [32, 33] {
        let error = io::Error::from_raw_os_error(raw);
        assert_eq!(
            AppError::from_io(&error).code,
            ErrorCode::PermissionDenied,
            "{raw}"
        );
    }
}
