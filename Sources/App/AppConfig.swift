import UIKit

/// Everything that's easy to change, in one place.
enum AppConfig {
    /// Hide Reels-format videos that Instagram mixes into the feed. Also in
    /// the app's settings; this is just the starting value.
    static let hideReelsInsideFeedByDefault = true

    /// Skip ads between stories.
    static let autoSkipStoryAds = true

    /// Instagram's "Following" feed: newest first, only people you follow.
    static let homePath = "/?variant=following"
    static let searchPath = "/explore/search/"

    /// How often to look for new messages: while the app is open, and (as
    /// "no sooner than", iOS picks the moment) in the background.
    static let inboxForegroundInterval: TimeInterval = 60
    static let inboxBackgroundInterval: TimeInterval = 60 * 60

    /// Tests point the app at the mock site in Tests/mock.
    static let baseURL: URL = {
        #if DEBUG
        if let value = ProcessInfo.processInfo.environment["INR_BASE_URL"], let url = URL(string: value) { return url }
        #endif
        return URL(string: "https://www.instagram.com")!
    }()

    static func url(_ path: String) -> URL {
        URL(string: path, relativeTo: baseURL)?.absoluteURL ?? baseURL
    }

    static func isInstagram(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return host == baseURL.host || host == "instagram.com" || host.hasSuffix(".instagram.com")
    }

    /// What Safari on this iPhone would send, so Instagram serves its
    /// current mobile site. (From iOS 26 Safari reports a frozen system
    /// version and the real browser version.)
    static let userAgent: String = {
        let parts = UIDevice.current.systemVersion.split(separator: ".").map(String.init)
        let major = Int(parts.first ?? "") ?? 18
        let minor = parts.count > 1 ? parts[1] : "0"
        let system = major >= 26 ? "18_7" : "\(major)_\(minor)"
        return "Mozilla/5.0 (iPhone; CPU iPhone OS \(system) like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/\(major).\(minor) Mobile/15E148 Safari/604.1"
    }()
}

/// Settings the user can change.
enum Settings {
    private static let defaults = UserDefaults.standard

    static var hideReelsInsideFeed: Bool {
        get { defaults.object(forKey: "hideReelsInsideFeed") as? Bool ?? AppConfig.hideReelsInsideFeedByDefault }
        set { defaults.set(newValue, forKey: "hideReelsInsideFeed") }
    }

    /// Minutes a day; 0 is no limit.
    static var dailyLimit: Int {
        get { defaults.integer(forKey: "dailyLimit") }
        set { defaults.set(newValue, forKey: "dailyLimit") }
    }

    static var refreshReminder: Bool {
        get { defaults.object(forKey: "refreshReminder") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "refreshReminder") }
    }
}

/// The last few hundred events, for "Copy debug log". Kept in memory only.
@MainActor
enum DebugLog {
    private static var lines: [String] = []
    private static let clock: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm:ss"
        return formatter
    }()

    static func add(_ text: String) {
        lines.append("\(clock.string(from: Date())) \(text)")
        if lines.count > 400 { lines.removeFirst(lines.count - 400) }
        #if DEBUG
        NSLog("INR %@", text)
        #endif
    }

    static var text: String {
        let info = Bundle.main.infoDictionary ?? [:]
        let version = info["CFBundleShortVersionString"] as? String ?? "?"
        return (["InstaNoReels \(version), iOS \(UIDevice.current.systemVersion)"] + lines).joined(separator: "\n")
    }
}
