package climbing.dusts.me

import android.net.Uri
import android.os.Message
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import androidx.appcompat.app.AlertDialog

class ClimbingWebChromeClient(
    private val host: MainActivityHost,
    private val fileChooserHandler: FileChooserHandler,
) : WebChromeClient() {

    override fun onProgressChanged(view: WebView?, newProgress: Int) {
        host.activity.updateLoadProgress(newProgress)
    }

    override fun onGeolocationPermissionsShowPrompt(
        origin: String?,
        callback: GeolocationPermissions.Callback?,
    ) {
        val host = origin?.let { originString ->
            val uri = if (originString.contains("://")) {
                Uri.parse(originString)
            } else {
                Uri.parse("https://$originString")
            }
            uri.host
        }
        val allowed = AppConfig.isAllowedHost(host)
        if (allowed) {
            callback?.invoke(origin, true, false)
        } else {
            callback?.invoke(origin, false, false)
        }
    }

    override fun onShowFileChooser(
        webView: WebView?,
        filePathCallback: ValueCallback<Array<Uri>>?,
        fileChooserParams: FileChooserParams?,
    ): Boolean {
        return fileChooserHandler.showFileChooser(filePathCallback, fileChooserParams)
    }

    override fun onJsAlert(
        view: WebView?,
        url: String?,
        message: String?,
        result: JsResult?,
    ): Boolean {
        val activity = host.activity
        AlertDialog.Builder(activity)
            .setMessage(message)
            .setPositiveButton(android.R.string.ok) { _, _ -> result?.confirm() }
            .setOnCancelListener { result?.cancel() }
            .show()
        return true
    }

    override fun onJsConfirm(
        view: WebView?,
        url: String?,
        message: String?,
        result: JsResult?,
    ): Boolean {
        val activity = host.activity
        AlertDialog.Builder(activity)
            .setMessage(message)
            .setNegativeButton(android.R.string.cancel) { _, _ -> result?.cancel() }
            .setPositiveButton(android.R.string.ok) { _, _ -> result?.confirm() }
            .setOnCancelListener { result?.cancel() }
            .show()
        return true
    }

    override fun onJsPrompt(
        view: WebView?,
        url: String?,
        message: String?,
        defaultValue: String?,
        result: JsPromptResult?,
    ): Boolean {
        val activity = host.activity
        val input = EditText(activity).apply {
            setText(defaultValue)
        }
        AlertDialog.Builder(activity)
            .setMessage(message)
            .setView(input)
            .setNegativeButton(android.R.string.cancel) { _, _ -> result?.cancel() }
            .setPositiveButton(android.R.string.ok) { _, _ ->
                result?.confirm(input.text?.toString())
            }
            .setOnCancelListener { result?.cancel() }
            .show()
        return true
    }

    override fun onCreateWindow(
        view: WebView?,
        isDialog: Boolean,
        isUserGesture: Boolean,
        resultMsg: Message?,
    ): Boolean {
        if (view == null || resultMsg == null) return false

        val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
        val tempWebView = WebView(view.context)
        tempWebView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                webView: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url
                if (AppConfig.isAllowedHost(uri.host)) {
                    NavigationHelper.loadInWebView(view, uri)
                } else if (NavigationHelper.shouldHandleExternally(uri)) {
                    NavigationHelper.openExternal(host.activity, uri)
                }
                return true
            }
        }
        transport.webView = tempWebView
        resultMsg.sendToTarget()
        return true
    }
}
