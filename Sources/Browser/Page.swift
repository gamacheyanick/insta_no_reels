import SafariServices
import UIKit
import WebKit

@MainActor
protocol PageDelegate: AnyObject {
    func page(_ page: Page, sent type: String, _ body: [String: Any])
    func pageFinishedLoading(_ page: Page)
    var presenter: UIViewController { get }
}

/// One Instagram web view and what surrounds it: loading, errors, recovery.
@MainActor
final class Page: NSObject {
    enum Role: Equatable {
        case home, search, messages, profile, detail, story

        /// The profile tab behaves like any opened page.
        var script: String {
            switch self {
            case .home: return "home"
            case .search: return "search"
            case .messages: return "messages"
            case .profile, .detail: return "detail"
            case .story: return "story"
            }
        }
    }

    let role: Role
    let view = UIView()
    let webView: WKWebView
    private(set) var root: URL?
    /// From core.js: home, search, stories, thread, inbox, login, create, post, other.
    private(set) var route = ""
    private(set) var loggedIn = false
    private(set) var isReady = false
    private(set) var loadedAt = Date.distantPast
    var overlayOpen = false
    weak var delegate: PageDelegate?

    private let spinner = UIActivityIndicatorView(style: .medium)
    private let errorView = ErrorView()
    private var hasAppeared = false
    private var offsetWatch: NSKeyValueObservation?
    /// WebKit may scroll again right after being corrected. Without a limit
    /// the two could go on forever, with the page frozen.
    private var undosLeft = 0
    private let refresh = UIRefreshControl()
    private var isVisible = true
    private var needsReload = false
    private var crashes: [Date] = []

    init(role: Role, account: Account, rules: WKContentRuleList?) {
        self.role = role
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = account.dataStore
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        let content = configuration.userContentController
        PageScripts.scripts(for: role).forEach(content.addUserScript)
        if let rules { content.add(rules) }
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: configuration)
        super.init()
        content.add(WeakHandler(self), name: "instaNoReels")

        webView.customUserAgent = AppConfig.userAgent
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsLinkPreview = false
        webView.isOpaque = false
        let background: UIColor = role == .story ? .black : .systemBackground
        webView.backgroundColor = background
        webView.scrollView.backgroundColor = background
        webView.underPageBackgroundColor = background
        view.backgroundColor = background
        #if DEBUG
        webView.isInspectable = true
        #endif

        if role != .story {
            refresh.addTarget(self, action: #selector(pulled), for: .valueChanged)
            webView.scrollView.refreshControl = refresh
        }
        for child in [webView, spinner, errorView] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        // These pages end at the keyboard already. WebKit also scrolls them up
        // for it, which would leave them half off the screen.
        offsetWatch = webView.scrollView.observe(\.contentOffset) { [weak self] scroll, _ in
            MainActor.assumeIsolated { self?.undoKeyboardScroll(scroll) }
        }
        let center = NotificationCenter.default
        for name in [UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardDidShowNotification, UIResponder.keyboardDidHideNotification] {
            center.addObserver(self, selector: #selector(keyboardMoved), name: name, object: nil)
        }
        spinner.color = role == .story ? .white : nil
        errorView.isHidden = true
        errorView.onRetry = { [weak self] in self?.retry() }
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            errorView.topAnchor.constraint(equalTo: view.topAnchor),
            errorView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            errorView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            errorView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
    }

    private func undoKeyboardScroll(_ scroll: UIScrollView) {
        guard undosLeft > 0, role == .story || route == "thread", !scroll.isTracking, !scroll.isDecelerating else { return }
        let end = role == .story ? 0 : max(0, scroll.contentSize.height - scroll.bounds.height)
        guard scroll.contentOffset.y > end + 0.5 else { return }
        undosLeft -= 1
        DebugLog.add("[\(role.script)] keyboard scroll: \(scroll.contentOffset.y) back to \(end)")
        if undosLeft == 0 { DebugLog.add("[\(role.script)] keyboard scroll: gave up at \(scroll.contentOffset.y), wanted \(end)") }
        scroll.contentOffset.y = end
    }

    @objc private func keyboardMoved() {
        undosLeft = 10
        undoKeyboardScroll(webView.scrollView)
    }

    /// Ends the web view's process instead of waiting for WebKit to notice.
    func close() {
        webView.stopLoading()
        webView.configuration.userContentController.removeAllScriptMessageHandlers()
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        view.removeFromSuperview()
    }

    // MARK: - Loading

    func load(_ path: String, asRoot: Bool = true) {
        let url = AppConfig.url(path)
        if asRoot { root = url }
        load(url)
    }

    private func load(_ url: URL) {
        isReady = false
        hasAppeared = false
        errorView.isHidden = true
        spinner.startAnimating()
        webView.load(URLRequest(url: url))
        // A page this app doesn't recognise still has to appear.
        let started = Date()
        loadedAt = started
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            guard let self, loadedAt == started else { return }
            if hasAppeared {
                spinner.stopAnimating()
            } else if !webView.isLoading, errorView.isHidden {
                // Never came, and WebKit didn't say why. Not a blank screen.
                DebugLog.add("[\(role.script)] nothing loaded")
                showError()
            }
        }
    }

    func reload() {
        if let root, webView.url == nil || role == .home { load(root) } else {
            loadedAt = Date()
            webView.reload()
        }
    }

    private func retry() {
        load(webView.url ?? root ?? AppConfig.baseURL)
    }

    /// Tries again if this page is showing the "no connection" screen.
    func retryIfFailed() {
        if !errorView.isHidden { retry() }
    }

    @objc private func pulled() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        reload()
    }

    /// Shows the page in `container`, or takes it off screen, where WebKit
    /// pauses it: no drawing, slowed timers, no video.
    func show(in container: UIView?) {
        let visible = container != nil
        isVisible = visible
        if let container {
            if view.superview !== container { container.fill(with: view) }
        } else {
            view.removeFromSuperview()
        }
        webView.setAllMediaPlaybackSuspended(!visible, completionHandler: nil)
        if visible, needsReload {
            needsReload = false
            retry()
        }
    }

    func run(_ script: String) {
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    /// Runs an async function body and returns what it returned.
    func call(_ body: String, _ arguments: [String: Any] = [:]) async -> Any? {
        // The Objective-C call. The Swift one needs libswiftWebKit, which the
        // iOS 18.4+ simulators can't find: the app would die at launch.
        await withCheckedContinuation { done in
            webView.__callAsyncJavaScript(body, arguments: arguments, inFrame: nil, in: .page) { result, _ in
                done.resume(returning: result)
            }
        }
    }

    var isAtRoot: Bool { webView.url?.path == root?.path }

    fileprivate func received(_ body: Any) {
        guard let body = body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "log":
            DebugLog.add("[\(role.script)] \(body["value"] as? String ?? "")")
            return
        case "route":
            route = body["route"] as? String ?? ""
            loggedIn = body["loggedIn"] as? Bool ?? false
            overlayOpen = false
            // On a tab's first page a back swipe would leave for the login page.
            webView.allowsBackForwardNavigationGestures = role != .story && !isAtRoot
            webView.scrollView.refreshControl = role == .story || route == "thread" || route == "create" ? nil : refresh
        case "ready":
            isReady = true
            spinner.stopAnimating()
            refresh.endRefreshing()
        case "overlay":
            overlayOpen = body["open"] as? Bool ?? false
        default:
            break
        }
        delegate?.page(self, sent: type, body)
    }

    private func failed(_ error: Error) {
        let error = error as NSError
        // Cancelled, or replaced by another load: not a failure.
        if error.code == NSURLErrorCancelled || (error.domain == "WebKitErrorDomain" && error.code == 102) { return }
        DebugLog.add("[\(role.script)] load failed: \(error.domain) \(error.code)")
        showError()
    }

    private func showError() {
        spinner.stopAnimating()
        refresh.endRefreshing()
        errorView.isHidden = false
        delegate?.pageFinishedLoading(self)
    }
}

// MARK: - Navigation

extension Page: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        // Frames inside the page (logins, captchas, embeds) are its business.
        if let frame = action.targetFrame, !frame.isMainFrame { return .allow }
        return decide(url)
    }

    /// Real page loads only; moves inside Instagram's page are core.js's job.
    private func decide(_ url: URL) -> WKNavigationActionPolicy {
        switch url.scheme?.lowercased() {
        case "http", "https":
            break
        case "about", "blob":
            return .allow
        case "mailto", "tel", "sms":
            UIApplication.shared.open(url)
            return .cancel
        default:
            return .cancel // instagram://, itms-apps://: "open in the app"
        }

        guard AppConfig.isInstagram(url) else {
            // Logging in can go through Facebook.
            let host = url.host?.lowercased() ?? ""
            if ["facebook.com", "meta.com", "fbsbx.com"].contains(where: { host == $0 || host.hasSuffix("." + $0) }) { return .allow }
            if ["apps.apple.com", "itunes.apple.com"].contains(host) { return .cancel }
            openOutside(url)
            return .cancel
        }

        // Links out go through l.instagram.com/?u=<address>.
        if url.host?.lowercased() == "l.instagram.com" {
            let target = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "u" }?.value
            openOutside(target.flatMap(URL.init(string:)) ?? url)
            return .cancel
        }

        let path = url.path
        let parts = path.split(separator: "/").map(String.init)
        if parts.first == "reels" {
            if parts.count == 2 { load("/p/\(parts[1])/", asRoot: false) }
            return .cancel
        }
        if parts.first == "explore", parts.dropFirst().first != "search" {
            if role == .search { load(AppConfig.searchPath) }
            return .cancel
        }
        return .allow
    }

    private func openOutside(_ url: URL) {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return }
        delegate?.presenter.present(SFSafariViewController(url: url), animated: true)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        errorView.isHidden = true
        if !hasAppeared { DebugLog.add(String(format: "[%@] shown after %.1fs", role.script, Date().timeIntervalSince(loadedAt))) }
        hasAppeared = true
        // WebKit turns this back on with every page.
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        spinner.stopAnimating() // a slow page that never says it's ready
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        refresh.endRefreshing()
        delegate?.pageFinishedLoading(self)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }

    /// iOS kills web pages when memory is short, which would otherwise leave
    /// a blank screen until the app is force-quit.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        DebugLog.add("[\(role.script)] page was ended by iOS")
        crashes = crashes.filter { $0.timeIntervalSinceNow > -60 } + [Date()]
        isReady = false
        if !isVisible {
            needsReload = true
        } else if crashes.count > 3 {
            errorView.isHidden = false // it keeps dying: stop, and offer a retry
        } else {
            retry()
        }
        delegate?.page(self, sent: "terminated", [:])
    }
}

// MARK: - Windows, dialogs, camera

extension Page: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // There are no other windows: open it here, or in Safari.
        if let url = action.request.url, decide(url) == .allow { webView.load(action.request) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        _ = await ask(message, cancel: false)
    }

    // Without this every confirm() silently answers "no".
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        await ask(message, cancel: true)
    }

    private func ask(_ message: String, cancel: Bool) async -> Bool {
        guard let presenter = delegate?.presenter, presenter.presentedViewController == nil, presenter.viewIfLoaded?.window != nil else { return false }
        return await withCheckedContinuation { answer in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            if cancel { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in answer.resume(returning: false) }) }
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in answer.resume(returning: true) })
            presenter.present(alert, animated: true)
        }
    }

    func webView(
        _ webView: WKWebView,
        decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
        initiatedBy frame: WKFrameInfo,
        type: WKMediaCaptureType
    ) async -> WKPermissionDecision {
        // iOS still asks the first time. Other sites get the web's own prompt.
        origin.host == "instagram.com" || origin.host.hasSuffix(".instagram.com") ? .grant : .prompt
    }
}

/// The web view keeps its message handler alive; this keeps that from keeping
/// the whole page alive.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    private weak var page: Page?
    init(_ page: Page) { self.page = page }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        page?.received(message.body)
    }
}

private final class ErrorView: UIView {
    var onRetry: () -> Void = {}

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .systemBackground
        let icon = UIImageView(image: UIImage(systemName: "wifi.slash", withConfiguration: UIImage.SymbolConfiguration(pointSize: 40, weight: .light)))
        icon.tintColor = .secondaryLabel
        let label = UILabel()
        label.text = "Couldn't load Instagram"
        label.font = .preferredFont(forTextStyle: .headline)
        var style = UIButton.Configuration.gray()
        style.title = "Try again"
        style.cornerStyle = .capsule
        let button = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in self?.onRetry() })
        button.accessibilityIdentifier = "retry"
        let stack = UIStackView(arrangedSubviews: [icon, label, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
}

extension UIView {
    func fill(with child: UIView) {
        child.translatesAutoresizingMaskIntoConstraints = false
        addSubview(child)
        NSLayoutConstraint.activate([
            child.topAnchor.constraint(equalTo: topAnchor),
            child.bottomAnchor.constraint(equalTo: bottomAnchor),
            child.leadingAnchor.constraint(equalTo: leadingAnchor),
            child.trailingAnchor.constraint(equalTo: trailingAnchor),
        ])
    }
}
