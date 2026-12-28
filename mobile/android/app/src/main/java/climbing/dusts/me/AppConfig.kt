package climbing.dusts.me

import android.net.Uri

object AppConfig {
    const val PRODUCTION_HOST = "climbing.example.org"
    const val STAGING_HOST = "dev.climbing.example.org"

    /** 与 Web 端 geo.ts 中 localStorage 键名一致 */
    const val USER_POSITION_CACHE_KEY = "icw_user_position_v1"

    val baseUrl: String = "https://$PRODUCTION_HOST/"

    const val DOWNLOADS_BASE_URL = "https://$PRODUCTION_HOST/downloads/"
    const val ANDROID_LATEST_MANIFEST = "android-latest.json"
    const val ANDROID_LATEST_APK = "indoorclimbing_android_latest.apk"

    val androidLatestManifestUrl: String = DOWNLOADS_BASE_URL + ANDROID_LATEST_MANIFEST
    val androidLatestApkUrl: String = DOWNLOADS_BASE_URL + ANDROID_LATEST_APK

    fun isAllowedHost(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        return host == PRODUCTION_HOST || host == STAGING_HOST
    }

    fun isAllowedUri(uri: Uri?): Boolean {
        return isAllowedHost(uri?.host)
    }
}
