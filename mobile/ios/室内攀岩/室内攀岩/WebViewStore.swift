import Foundation
import Observation
import WebKit

@MainActor
@Observable
final class WebViewStore {
    var estimatedProgress: Double = 0
    var isLoading = true
    var hasLoadedOnce = false
    var showLoadError = false
    var errorMessage = ""

    weak var webView: WKWebView?

    func reload() {
        showLoadError = false
        errorMessage = ""
        isLoading = true
        if let webView {
            if webView.url != nil {
                webView.reload()
            } else {
                webView.load(URLRequest(url: AppConfig.baseURL))
            }
        }
    }

    func loadHome() {
        showLoadError = false
        errorMessage = ""
        isLoading = true
        webView?.load(URLRequest(url: AppConfig.baseURL))
    }
}
