import Foundation
import Security
import WebKit

/// An account's Instagram cookies, copied while the app is open. Background
/// message checks use them directly: web views don't run in the background.
struct SessionCookies: Codable {
    var values: [String: String]
    var capturedAt: Date

    var cookieHeader: String { values.map { "\($0.key)=\($0.value)" }.joined(separator: "; ") }
    var csrfToken: String? { values["csrftoken"] }
    var userID: String? { values["ds_user_id"] }
    var isLoggedIn: Bool { values["sessionid"] != nil && userID != nil }
}

/// Kept in the Keychain: these are as good as the password. (They used to be
/// in UserDefaults, a plain file that also ends up in backups.)
enum SessionCookieStore {
    private static let service = "instagram-session"

    @MainActor
    static func capture(from store: WKHTTPCookieStore, accountID: String) async {
        let cookies = await store.allCookies().filter { cookie in
            let domain = cookie.domain.hasPrefix(".") ? String(cookie.domain.dropFirst()) : cookie.domain
            return domain == "instagram.com" || domain.hasSuffix(".instagram.com") || domain == AppConfig.baseURL.host
        }
        guard !cookies.isEmpty else { return }
        var values: [String: String] = [:]
        for cookie in cookies { values[cookie.name] = cookie.value }
        save(SessionCookies(values: values, capturedAt: Date()), accountID: accountID)
    }

    static func load(accountID: String) -> SessionCookies? {
        var query = item(accountID)
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(SessionCookies.self, from: data)
    }

    static func remove(accountID: String) {
        SecItemDelete(item(accountID) as CFDictionary)
    }

    /// Clears what the first version left in UserDefaults. The next page
    /// load captures the session again.
    static func removeOldCopy() {
        UserDefaults.standard.removeObject(forKey: "sessionCookies")
    }

    private static func save(_ cookies: SessionCookies, accountID: String) {
        guard let data = try? JSONEncoder().encode(cookies) else { return }
        // Readable while locked (after the first unlock), or background
        // checks would only work with the phone open.
        let fields: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        if SecItemUpdate(item(accountID) as CFDictionary, fields as CFDictionary) == errSecItemNotFound {
            SecItemAdd(item(accountID).merging(fields) { $1 } as CFDictionary, nil)
        }
    }

    private static func item(_ accountID: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: accountID,
        ]
    }
}
