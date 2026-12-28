import SwiftUI
import WebKit

enum WebShellStyle {
    static let backgroundColor = UIColor.white
}

final class WebViewContainerViewController: UIViewController {
    var store: WebViewStore!
    var coordinator: WebViewCoordinator!

    private var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        view.backgroundColor = WebShellStyle.backgroundColor

        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.websiteDataStore = .default()
        configuration.userContentController.addUserScript(WebViewCoordinator.iosViewportLockUserScript)
        configuration.userContentController.addUserScript(WebViewCoordinator.iosLayoutUserScript)

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = coordinator
        webView.uiDelegate = coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        WebViewCoordinator.configureFixedPageScale(on: webView.scrollView)
        webView.isOpaque = true
        webView.backgroundColor = WebShellStyle.backgroundColor
        webView.scrollView.backgroundColor = WebShellStyle.backgroundColor
        if #available(iOS 15.0, *) {
            webView.underPageBackgroundColor = WebShellStyle.backgroundColor
        }
        webView.translatesAutoresizingMaskIntoConstraints = false
        self.webView = webView

        let refreshControl = UIRefreshControl()
        refreshControl.addAction(
            UIAction { [weak webView] _ in
                webView?.reload()
            },
            for: .valueChanged
        )
        webView.scrollView.refreshControl = refreshControl

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        resetScrollInsets()

        coordinator.attach(to: webView)
        if !coordinator.hasLoadedInitialURL {
            coordinator.hasLoadedInitialURL = true
            webView.load(URLRequest(url: AppConfig.baseURL))
        }
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        resetScrollInsets()
    }

    private func resetScrollInsets() {
        guard let webView else { return }
        webView.scrollView.contentInset = .zero
        webView.scrollView.scrollIndicatorInsets = .zero
        webView.scrollView.verticalScrollIndicatorInsets = .zero
        webView.scrollView.horizontalScrollIndicatorInsets = .zero
    }
}

struct WebView: UIViewControllerRepresentable {
    let store: WebViewStore

    func makeCoordinator() -> WebViewCoordinator {
        WebViewCoordinator(store: store)
    }

    func makeUIViewController(context: Context) -> WebViewContainerViewController {
        let controller = WebViewContainerViewController()
        controller.store = store
        controller.coordinator = context.coordinator
        return controller
    }

    func updateUIViewController(_ uiViewController: WebViewContainerViewController, context: Context) {}
}
