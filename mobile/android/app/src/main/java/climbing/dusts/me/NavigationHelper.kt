package climbing.dusts.me

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.WebView
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri

object NavigationHelper {
    fun shouldHandleExternally(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme == "tel" || scheme == "mailto") return true
        if (scheme == "http" || scheme == "https") {
            return !AppConfig.isAllowedHost(uri.host)
        }
        return false
    }

    fun openExternal(context: Context, uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        return when {
            scheme == "tel" || scheme == "mailto" -> {
                try {
                    context.startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } catch (_: ActivityNotFoundException) {
                    false
                }
            }
            scheme == "http" || scheme == "https" -> {
                openCustomTab(context, uri)
                true
            }
            else -> false
        }
    }

    fun openCustomTab(context: Context, uri: Uri) {
        try {
            CustomTabsIntent.Builder()
                .setShowTitle(true)
                .build()
                .launchUrl(context, uri)
        } catch (_: ActivityNotFoundException) {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri))
        }
    }

    /**
     * 处理主框架 / 新窗口导航。返回 true 表示已消费，WebView 不应再默认加载。
     */
    fun handleNavigation(context: Context, webView: WebView, uri: Uri, isMainFrame: Boolean): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false

        if (scheme == "tel" || scheme == "mailto") {
            openExternal(context, uri)
            return true
        }

        if (scheme != "http" && scheme != "https") {
            return false
        }

        if (AppConfig.isAllowedHost(uri.host)) {
            if (!isMainFrame) {
                return false
            }
            val current = webView.url?.toUri()
            if (current?.host == uri.host && current?.path == uri.path) {
                return false
            }
            return false
        }

        openCustomTab(context, uri)
        return true
    }

    fun loadInWebView(webView: WebView, uri: Uri) {
        webView.loadUrl(uri.toString())
    }
}
