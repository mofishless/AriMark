//! 导航保护的测试：只允许应用自己的入口。

use tauri::Url;

use crate::navigation::is_app_page;

fn page(url: &str) -> Url {
    Url::parse(url).expect("测试地址应能解析")
}

#[test]
fn the_packaged_entry_page_is_allowed() {
    let origin = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    for path in ["/", "/index.html", "/#heading"] {
        assert!(is_app_page(&page(&format!("{origin}{path}")), None));
    }
    assert!(!is_app_page(&page(&format!("{origin}/assets/a.js")), None));
    assert!(!is_app_page(&page(&format!("{origin}:1420/")), None));
    assert!(is_app_page(&page("about:blank"), None));
}

#[test]
fn only_the_configured_development_origin_is_allowed() {
    let dev = page("http://localhost:1420/");
    assert!(is_app_page(&dev, Some(&dev)));
    assert!(!is_app_page(&dev, None));
    for address in [
        "http://127.0.0.1:1420/",
        "http://localhost:1421/",
        "https://localhost:1420/",
    ] {
        assert!(!is_app_page(&page(address), Some(&dev)));
    }
}

#[test]
fn other_urls_are_not_app_pages() {
    let dev = page("http://localhost:1420/");
    for address in [
        "https://example.com/",
        "https://tauri.localhost/",
        "file:///C:/notes/readme.md",
        "asset://localhost/picture.png",
        "about:srcdoc",
    ] {
        assert!(!is_app_page(&page(address), None), "不应放行：{address}");
        assert!(
            !is_app_page(&page(address), Some(&dev)),
            "不应放行：{address}"
        );
    }
}
