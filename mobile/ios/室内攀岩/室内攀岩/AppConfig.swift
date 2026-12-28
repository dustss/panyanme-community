import Foundation

enum AppConfig {
    static let productionHost = "climbing.example.org"
    static let stagingHost = "dev.climbing.example.org"

    static var baseURL: URL {
        // 将 productionHost 改为你部署的 HTTPS 站点。
        URL(string: "https://\(productionHost)")!
    }

    static func isAllowedHost(_ host: String?) -> Bool {
        guard let host else { return false }
        return host == productionHost || host == stagingHost
    }

    /// 与 Web 端 geo.ts 中 localStorage 键名一致
    static let userPositionCacheKey = "icw_user_position_v1"
    static let userPositionMaxAgeMs: Int = 3 * 60 * 60 * 1000
}
