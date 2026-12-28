package climbing.dusts.me

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import androidx.appcompat.app.AlertDialog
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

class AppUpdateChecker(
    private val activity: MainActivity,
) {
    private val updateInProgress = AtomicBoolean(false)
    private var downloadDialog: AlertDialog? = null

    fun checkForUpdate() {
        if (!updateInProgress.compareAndSet(false, true)) return
        Thread {
            try {
                if (!isNetworkAvailable()) return@Thread
                val remote = fetchRemoteRelease() ?: return@Thread
                if (remote.versionCode <= BuildConfig.VERSION_CODE) return@Thread
                activity.runOnUiThread { showDownloadDialog(remote.versionName) }
                val apkFile = downloadApk(remote.apkUrl) { progress ->
                    activity.runOnUiThread { updateDownloadProgress(progress) }
                }
                activity.runOnUiThread {
                    dismissDownloadDialog()
                    promptInstall(apkFile, remote.versionName)
                }
            } catch (e: Exception) {
                activity.runOnUiThread { dismissDownloadDialog() }
                if (BuildConfig.DEBUG) {
                    Log.w(TAG, "检查或下载更新失败", e)
                }
            } finally {
                updateInProgress.set(false)
            }
        }.start()
    }

    private fun isNetworkAvailable(): Boolean {
        val monitor = activity.networkMonitor ?: return true
        return monitor.isCurrentlyConnected()
    }

    private fun fetchRemoteRelease(): RemoteRelease? {
        val connection = openGet(AppConfig.androidLatestManifestUrl)
        return try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
            val body = connection.inputStream.bufferedReader().readText()
            parseRemoteRelease(body)
        } finally {
            connection.disconnect()
        }
    }

    private fun showDownloadDialog(versionName: String) {
        downloadDialog?.dismiss()
        downloadDialog = AlertDialog.Builder(activity)
            .setTitle(R.string.update_downloading_title)
            .setMessage(activity.getString(R.string.update_downloading_message, versionName))
            .setCancelable(false)
            .create()
            .also { it.show() }
    }

    private fun updateDownloadProgress(progress: Int) {
        downloadDialog?.setMessage(
            activity.getString(
                R.string.update_downloading_progress,
                progress.coerceIn(0, 100),
            ),
        )
    }

    private fun dismissDownloadDialog() {
        downloadDialog?.dismiss()
        downloadDialog = null
    }

    private fun promptInstall(apkFile: File, versionName: String) {
        if (!activity.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(activity)
                .setTitle(R.string.update_install_permission_title)
                .setMessage(R.string.update_install_permission_message)
                .setPositiveButton(R.string.update_install_permission_action) { _, _ ->
                    openInstallPermissionSettings()
                }
                .setNegativeButton(android.R.string.cancel, null)
                .show()
            return
        }

        AlertDialog.Builder(activity)
            .setTitle(R.string.update_ready_title)
            .setMessage(activity.getString(R.string.update_ready_message, versionName))
            .setPositiveButton(R.string.update_install_action) { _, _ ->
                launchInstall(apkFile)
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun openInstallPermissionSettings() {
        val intent = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${activity.packageName}"),
        )
        activity.startActivity(intent)
    }

    private fun launchInstall(apkFile: File) {
        val uri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            apkFile,
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.startActivity(intent)
    }

    private fun downloadApk(apkUrl: String, onProgress: (Int) -> Unit): File {
        val updatesDir = File(activity.cacheDir, "updates").apply { mkdirs() }
        val apkFile = File(updatesDir, "indoorclimbing-update.apk")
        if (apkFile.exists()) apkFile.delete()

        val connection = openGet(apkUrl)
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IllegalStateException("下载失败：HTTP ${connection.responseCode}")
            }
            val totalBytes = connection.contentLengthLong.takeIf { it > 0 }
            connection.inputStream.use { input ->
                FileOutputStream(apkFile).use { output ->
                    val buffer = ByteArray(8 * 1024)
                    var downloaded = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        downloaded += read
                        if (totalBytes != null) {
                            onProgress(((downloaded * 100) / totalBytes).toInt())
                        }
                    }
                }
            }
        } finally {
            connection.disconnect()
        }
        onProgress(100)
        return apkFile
    }

    private fun openGet(url: String): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = CONNECT_TIMEOUT_MS
        connection.readTimeout = READ_TIMEOUT_MS
        connection.requestMethod = "GET"
        connection.instanceFollowRedirects = true
        return connection
    }

    data class RemoteRelease(
        val versionCode: Int,
        val versionName: String,
        val apkUrl: String,
    )

    companion object {
        private const val TAG = "AppUpdateChecker"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 120_000

        fun parseRemoteRelease(json: String): RemoteRelease? {
            val root = JSONObject(json)
            val versionCode = root.optInt("versionCode", -1)
            val versionName = root.optString("versionName", "").trim()
            val apkUrl = root.optString("apkUrl", "").trim()
            if (versionCode < 0 || versionName.isEmpty() || apkUrl.isEmpty()) return null
            return RemoteRelease(versionCode, versionName, apkUrl)
        }
    }
}
