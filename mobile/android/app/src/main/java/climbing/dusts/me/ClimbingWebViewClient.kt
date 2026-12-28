package climbing.dusts.me

import android.graphics.Bitmap
import android.net.http.SslError
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

class ClimbingWebViewClient(
    private val host: MainActivityHost,
) : WebViewClient() {

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (!request.isForMainFrame) {
            return false
        }
        val uri = request.url
        return NavigationHelper.handleNavigation(host.activity, view, uri, isMainFrame = true)
    }

    @Deprecated("Deprecated in Java")
    override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
        val uri = android.net.Uri.parse(url)
        return NavigationHelper.handleNavigation(host.activity, view, uri, isMainFrame = true)
    }

    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        host.onPageStarted()
    }

    override fun onPageFinished(view: WebView, url: String?) {
        host.onPageFinished(url)
    }

    override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError,
    ) {
        if (!request.isForMainFrame) return
        host.onMainFrameError(error.errorCode, error.description?.toString())
    }

    @Deprecated("Deprecated in Java")
    override fun onReceivedError(
        view: WebView,
        errorCode: Int,
        description: String?,
        failingUrl: String?,
    ) {
        host.onMainFrameError(errorCode, description)
    }

    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
        handler.cancel()
        host.onMainFrameError(ERROR_SSL, "SSL 证书错误")
    }
}

interface MainActivityHost {
    val activity: MainActivity
    fun onPageStarted()
    fun onPageFinished(url: String?)
    fun onMainFrameError(errorCode: Int, description: String?)
}

private const val ERROR_SSL = -11
