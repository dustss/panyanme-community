import PhotosUI
import SafariServices
import UIKit
import UniformTypeIdentifiers
import WebKit

@MainActor
final class WebViewCoordinator: NSObject {
    private static let viewportLockScriptSource = """
    (function() {
      try {
        function lockViewport(meta) {
          var content = meta.getAttribute('content') || '';
          var parts = content.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
          var keys = {};
          parts.forEach(function(part) {
            var kv = part.split('=');
            if (!kv[0]) return;
            keys[kv[0].trim()] = (kv[1] || '').trim();
          });
          keys.width = keys.width || 'device-width';
          keys['initial-scale'] = '1';
          keys['maximum-scale'] = '1';
          keys['user-scalable'] = 'no';
          keys['viewport-fit'] = keys['viewport-fit'] || 'cover';
          meta.setAttribute(
            'content',
            Object.keys(keys).map(function(key) { return key + '=' + keys[key]; }).join(', ')
          );
        }

        var meta = document.querySelector('meta[name="viewport"]');
        if (meta) {
          lockViewport(meta);
        } else {
          meta = document.createElement('meta');
          meta.name = 'viewport';
          meta.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
          (document.head || document.documentElement).appendChild(meta);
        }
      } catch (e) {}
    })();
    """

    static let iosViewportLockUserScript = WKUserScript(
        source: viewportLockScriptSource,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true
    )

    static let iosLayoutUserScript = WKUserScript(
        source: """
        (function() {
          try {
            \(viewportLockScriptSource)

            var styleId = 'icw-ios-shell-style';
            if (document.getElementById(styleId)) return;
            var style = document.createElement('style');
            style.id = styleId;
            style.textContent = [
              'html, body { background-color: #ffffff !important; }',
              'html {',
              '  height: -webkit-fill-available;',
              '  touch-action: manipulation;',
              '  -webkit-text-size-adjust: 100%;',
              '  text-size-adjust: 100%;',
              '}',
              'body {',
              '  min-height: 100vh;',
              '  min-height: -webkit-fill-available;',
              '  margin: 0;',
              '  padding-bottom: 0 !important;',
              '  touch-action: manipulation;',
              '}',
              'input, textarea, select { font-size: 16px !important; }',
              '[data-allow-page-zoom], [data-allow-page-zoom] * { touch-action: auto; }',
              'nav.fixed.bottom-0, footer, [class*="bottom-nav"], [class*="tab-bar"], [class*="tabbar"] {',
              '  bottom: 0 !important;',
              '  padding-bottom: env(safe-area-inset-bottom, 0px) !important;',
              '}'
            ].join('\\n');
            document.head.appendChild(style);
          } catch (e) {}
        })();
        """,
        injectionTime: .atDocumentEnd,
        forMainFrameOnly: true
    )

    static func configureFixedPageScale(on scrollView: UIScrollView) {
        scrollView.minimumZoomScale = 1.0
        scrollView.maximumZoomScale = 1.0
        scrollView.bouncesZoom = false
        scrollView.pinchGestureRecognizer?.isEnabled = false
        if scrollView.zoomScale != 1.0 {
            scrollView.setZoomScale(1.0, animated: false)
        }
    }

    let store: WebViewStore
    var hasLoadedInitialURL = false
    private var progressObservation: NSKeyValueObservation?
    private var openPanelCompletion: (([URL]?) -> Void)?

    init(store: WebViewStore) {
        self.store = store
    }

    func attach(to webView: WKWebView) {
        if store.webView === webView, progressObservation != nil {
            return
        }
        progressObservation?.invalidate()
        store.webView = webView
        let store = store
        progressObservation = webView.observe(\.estimatedProgress, options: [.new]) { webView, _ in
            let progress = webView.estimatedProgress
            DispatchQueue.main.async {
                store.estimatedProgress = progress
                store.isLoading = progress < 1.0
            }
        }
    }

    private func presentPicker(allowsMultiple: Bool, completionHandler: @escaping ([URL]?) -> Void) {
        openPanelCompletion = completionHandler

        var config = PHPickerConfiguration(photoLibrary: .shared())
        config.filter = .any(of: [.images, .videos])
        config.selectionLimit = allowsMultiple ? 0 : 1

        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self

        guard let presenter = topViewController() else {
            completionHandler(nil)
            openPanelCompletion = nil
            return
        }
        presenter.present(picker, animated: true)
    }

    private func topViewController(base: UIViewController? = nil) -> UIViewController? {
        let base = base ?? UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)?
            .rootViewController

        if let nav = base as? UINavigationController {
            return topViewController(base: nav.visibleViewController)
        }
        if let tab = base as? UITabBarController {
            return topViewController(base: tab.selectedViewController)
        }
        if let presented = base?.presentedViewController {
            return topViewController(base: presented)
        }
        return base
    }

    private func finishOpenPanel(with urls: [URL]?) {
        openPanelCompletion?(urls)
        openPanelCompletion = nil
    }

    private func presentSafari(url: URL, from webView: WKWebView) {
        let safari = SFSafariViewController(url: url)
        topViewController(base: webView.window?.rootViewController)?.present(safari, animated: true)
    }

    private func presentJavaScriptDialog(
        on webView: WKWebView,
        alert: UIAlertController,
        completion: @escaping () -> Void
    ) {
        guard let presenter = topViewController(base: webView.window?.rootViewController) else {
            completion()
            return
        }
        presenter.present(alert, animated: true, completion: nil)
    }
}

extension WebViewCoordinator: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        store.showLoadError = false
        store.errorMessage = ""
        store.isLoading = true
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        store.hasLoadedOnce = true
        store.isLoading = false
        store.showLoadError = false
        webView.scrollView.refreshControl?.endRefreshing()
        Self.configureFixedPageScale(on: webView.scrollView)
        resetNativeScrollInsets(on: webView)
        applyIOSLayoutFixes(to: webView)
        LocationService.shared.injectCachedLocation(into: webView)
    }

    private func resetNativeScrollInsets(on webView: WKWebView) {
        webView.scrollView.contentInset = .zero
        webView.scrollView.scrollIndicatorInsets = .zero
        webView.scrollView.verticalScrollIndicatorInsets = .zero
        webView.scrollView.horizontalScrollIndicatorInsets = .zero
    }

    private func applyIOSLayoutFixes(to webView: WKWebView) {
        webView.evaluateJavaScript(Self.iosLayoutUserScript.source, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleNavigationFailure(error, webView: webView, isProvisional: false)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleNavigationFailure(error, webView: webView, isProvisional: true)
    }

    private func handleNavigationFailure(_ error: Error, webView: WKWebView, isProvisional: Bool) {
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled {
            return
        }
        // 主文档已加载成功时，忽略后续子资源失败，避免误报全页错误。
        if store.hasLoadedOnce, !isProvisional {
            return
        }
        store.isLoading = false
        store.showLoadError = true
        #if DEBUG
        store.errorMessage = "页面加载失败（\(nsError.code)）：\(error.localizedDescription)"
        #else
        store.errorMessage = "页面加载失败，请检查网络后重试。"
        #endif
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }

        let scheme = url.scheme?.lowercased() ?? ""

        // iframe / 子 frame 内导航应放行，不能 cancel 后在主 frame 重载。
        if let frame = navigationAction.targetFrame, !frame.isMainFrame {
            decisionHandler(.allow)
            return
        }

        // target=_blank 或无 frame：在当前 WebView 打开站内页，站外用 Safari。
        if navigationAction.targetFrame == nil {
            if AppConfig.isAllowedHost(url.host) {
                webView.load(URLRequest(url: url))
            } else if ["http", "https"].contains(scheme) {
                presentSafari(url: url, from: webView)
            } else if scheme == "tel" || scheme == "mailto" {
                UIApplication.shared.open(url)
            }
            decisionHandler(.cancel)
            return
        }

        if let host = url.host, !AppConfig.isAllowedHost(host) {
            if ["http", "https"].contains(scheme) {
                presentSafari(url: url, from: webView)
                decisionHandler(.cancel)
                return
            }
        }

        decisionHandler(.allow)
    }
}

extension WebViewCoordinator: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "好", style: .default) { _ in
            completionHandler()
        })
        presentJavaScriptDialog(on: webView, alert: alert, completion: completionHandler)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in
            completionHandler(false)
        })
        alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in
            completionHandler(true)
        })
        presentJavaScriptDialog(on: webView, alert: alert) {
            completionHandler(false)
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { textField in
            textField.text = defaultText
            textField.clearButtonMode = .whileEditing
        }

        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in
            completionHandler(nil)
        })

        if let defaultText, !defaultText.isEmpty {
            alert.addAction(UIAlertAction(title: "复制", style: .default) { _ in
                UIPasteboard.general.string = defaultText
                completionHandler(defaultText)
            })
        }

        alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in
            completionHandler(alert.textFields?.first?.text)
        })

        presentJavaScriptDialog(on: webView, alert: alert) {
            completionHandler(nil)
        }
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = navigationAction.request.url else { return nil }

        if AppConfig.isAllowedHost(url.host) {
            webView.load(URLRequest(url: url))
        } else if ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            presentSafari(url: url, from: webView)
        }
        return nil
    }

    @available(iOS 18.4, *)
    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        presentPicker(allowsMultiple: parameters.allowsMultipleSelection, completionHandler: completionHandler)
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: [AnyHashable: Any],
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let allowsMultiple = (parameters["allowsMultipleSelection"] as? Bool) ?? false
        presentPicker(allowsMultiple: allowsMultiple, completionHandler: completionHandler)
    }
}

extension WebViewCoordinator: PHPickerViewControllerDelegate {
    nonisolated func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        Task { @MainActor in
            picker.dismiss(animated: true)

            guard !results.isEmpty else {
                finishOpenPanel(with: nil)
                return
            }

            var urls: [URL] = []
            for result in results {
                if let url = await copyPickerItemToTemporaryFile(result) {
                    urls.append(url)
                }
            }
            finishOpenPanel(with: urls.isEmpty ? nil : urls)
        }
    }

    private func copyPickerItemToTemporaryFile(_ result: PHPickerResult) async -> URL? {
        await withCheckedContinuation { continuation in
            if result.itemProvider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                result.itemProvider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
                    continuation.resume(returning: Self.persistTemporaryCopy(from: url))
                }
                return
            }
            if result.itemProvider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) {
                result.itemProvider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
                    continuation.resume(returning: Self.persistTemporaryCopy(from: url))
                }
                return
            }
            if result.itemProvider.hasItemConformingToTypeIdentifier(UTType.data.identifier) {
                result.itemProvider.loadFileRepresentation(forTypeIdentifier: UTType.data.identifier) { url, _ in
                    continuation.resume(returning: Self.persistTemporaryCopy(from: url))
                }
                return
            }
            continuation.resume(returning: nil)
        }
    }

    private nonisolated static func persistTemporaryCopy(from sourceURL: URL?) -> URL? {
        guard let sourceURL else { return nil }
        let ext = sourceURL.pathExtension.isEmpty ? "dat" : sourceURL.pathExtension
        let destination = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
            .appendingPathExtension(ext)
        do {
            if FileManager.default.fileExists(atPath: destination.path) {
                try FileManager.default.removeItem(at: destination)
            }
            try FileManager.default.copyItem(at: sourceURL, to: destination)
            return destination
        } catch {
            return nil
        }
    }
}
