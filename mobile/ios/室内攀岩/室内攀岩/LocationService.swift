import CoreLocation
import Foundation
import WebKit

@MainActor
final class LocationService: NSObject {
    static let shared = LocationService()

    private let manager = CLLocationManager()
    private var pendingWebView: WKWebView?

    private override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func requestPermissionIfNeeded() {
        switch manager.authorizationStatus {
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways:
            cacheLocationForWebIfPossible()
        default:
            break
        }
    }

    func injectCachedLocation(into webView: WKWebView) {
        pendingWebView = webView
        guard manager.authorizationStatus == .authorizedWhenInUse ||
            manager.authorizationStatus == .authorizedAlways else {
            return
        }
        cacheLocationForWebIfPossible()
    }

    private func cacheLocationForWebIfPossible() {
        guard let location = manager.location else {
            manager.requestLocation()
            return
        }
        injectLocation(location, into: pendingWebView)
    }

    private func injectLocation(_ location: CLLocation, into webView: WKWebView?) {
        guard let webView else { return }

        let latitude = location.coordinate.latitude
        let longitude = location.coordinate.longitude
        let cachedAt = Int(Date().timeIntervalSince1970 * 1000)
        let script = """
        try {
          localStorage.setItem('\(AppConfig.userPositionCacheKey)', JSON.stringify({
            latitude: \(latitude),
            longitude: \(longitude),
            cachedAt: \(cachedAt)
          }));
        } catch (e) {}
        """
        webView.evaluateJavaScript(script, completionHandler: nil)
    }
}

extension LocationService: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in
            switch manager.authorizationStatus {
            case .authorizedWhenInUse, .authorizedAlways:
                cacheLocationForWebIfPossible()
            default:
                break
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in
            injectLocation(location, into: pendingWebView)
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Web 端会在用户操作时再次请求定位
    }
}
