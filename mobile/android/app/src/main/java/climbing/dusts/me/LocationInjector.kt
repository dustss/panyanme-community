package climbing.dusts.me

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.webkit.WebView
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource

class LocationInjector(private val context: Context) {

    private val fusedClient = LocationServices.getFusedLocationProviderClient(context)

    fun requestPermissionIfNeeded(activity: androidx.activity.ComponentActivity) {
        if (hasLocationPermission()) {
            return
        }
        activity.requestPermissions(
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION),
            REQUEST_LOCATION_PERMISSION,
        )
    }

    fun hasLocationPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun injectCachedLocation(webView: WebView) {
        if (!hasLocationPermission()) return

        fusedClient.lastLocation
            .addOnSuccessListener { location ->
                if (location != null) {
                    injectLocation(webView, location.latitude, location.longitude)
                } else {
                    requestFreshLocation(webView)
                }
            }
            .addOnFailureListener {
                requestFreshLocation(webView)
            }
    }

    private fun requestFreshLocation(webView: WebView) {
        if (!hasLocationPermission()) return
        val token = CancellationTokenSource()
        fusedClient.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, token.token)
            .addOnSuccessListener { location ->
                if (location != null) {
                    injectLocation(webView, location.latitude, location.longitude)
                }
            }
    }

    private fun injectLocation(webView: WebView, latitude: Double, longitude: Double) {
        val cachedAt = System.currentTimeMillis()
        val script = """
            try {
              localStorage.setItem('${AppConfig.USER_POSITION_CACHE_KEY}', JSON.stringify({
                latitude: $latitude,
                longitude: $longitude,
                cachedAt: $cachedAt
              }));
            } catch (e) {}
        """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    companion object {
        const val REQUEST_LOCATION_PERMISSION = 1001
    }
}
