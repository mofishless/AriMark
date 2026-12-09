//! 主窗口只加载应用入口；外部链接交给系统浏览器。

use tauri::{Manager, Url, plugin::TauriPlugin};

#[cfg(windows)]
const BUNDLED_ORIGIN: (&str, &str) = ("http", "tauri.localhost");
#[cfg(not(windows))]
const BUNDLED_ORIGIN: (&str, &str) = ("tauri", "localhost");

/// 只允许导航到应用入口或开发服务器的应用入口，不限制页面内部加载静态资源。
pub(crate) fn is_app_page(url: &Url, dev_url: Option<&Url>) -> bool {
    let scheme = url.scheme();
    let host = url.host_str();
    let path = url.path();
    if url.as_str() == "about:blank" {
        return true;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let (bundled_scheme, bundled_host) = BUNDLED_ORIGIN;
    let bundled = scheme == bundled_scheme && host == Some(bundled_host) && url.port().is_none();
    let dev = dev_url.is_some_and(|configured| {
        scheme == configured.scheme()
            && host == configured.host_str()
            && url.port_or_known_default() == configured.port_or_known_default()
    });
    (bundled || dev) && matches!(path, "" | "/" | "/index.html")
}

pub(crate) fn init() -> TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("navigation-guard")
        .on_navigation(|webview, url| {
            let dev_url = if cfg!(dev) {
                webview.config().build.dev_url.as_ref()
            } else {
                None
            };
            is_app_page(url, dev_url)
        })
        .build()
}
