import WebKit

/// Loads Resources/Web and turns it into user scripts, plus the list of
/// requests WebKit should drop by itself.
@MainActor
enum PageScripts {
    private static func file(_ name: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: nil, subdirectory: "Web"),
              let text = try? String(contentsOf: url, encoding: .utf8)
        else {
            assertionFailure("missing Web/\(name)")
            return ""
        }
        return text
    }

    private static let sources = ["core.js", "home.js", "search.js", "stories.js", "viewer.js", "messages.js", "detail.js"].map(file)
    private static let css = file("style.css")

    static func scripts(for role: Page.Role) -> [WKUserScript] {
        let config: [String: Any] = [
            "role": role.script,
            "homePath": AppConfig.homePath,
            "hideReelsInsideFeed": Settings.hideReelsInsideFeed,
            "autoSkipStoryAds": AppConfig.autoSkipStoryAds,
        ]
        let setup = "window.__inrConfig = \(json(config)); window.__inrCSS = \(json(css));"
        return ([setup] + sources).map {
            WKUserScript(source: $0, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        }
    }

    /// A Swift value as a JavaScript literal.
    static func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed) else { return "null" }
        return String(decoding: data, as: UTF8.self)
    }

    // MARK: - Requests

    /// Analytics and ad beacons. Dropped inside WebKit, before they cost the
    /// page anything.
    private static let rules = """
    [
      {"trigger": {"url-filter": "/ajax/bz"}, "action": {"type": "block"}},
      {"trigger": {"url-filter": "logging_client_events"}, "action": {"type": "block"}},
      {"trigger": {"url-filter": "facebook\\\\.com/tr[/?]"}, "action": {"type": "block"}},
      {"trigger": {"url-filter": "doubleclick\\\\.net"}, "action": {"type": "block"}},
      {"trigger": {"url-filter": "google-analytics\\\\.com"}, "action": {"type": "block"}}
    ]
    """

    private static var ruleList: WKContentRuleList?

    static func ruleListLoaded() async -> WKContentRuleList? {
        if let ruleList { return ruleList }
        let name = "requests-1" // bump when `rules` changes
        guard let store = WKContentRuleListStore.default() else { return nil }
        if let saved = try? await store.contentRuleList(forIdentifier: name) {
            ruleList = saved
        } else {
            do {
                ruleList = try await store.compileContentRuleList(forIdentifier: name, encodedContentRuleList: rules)
            } catch {
                DebugLog.add("rules: \(error.localizedDescription)")
            }
        }
        return ruleList
    }
}
