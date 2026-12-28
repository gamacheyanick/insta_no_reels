import UIKit
import WebKit

/// One account's pages: a page per tab, one opened on top of the feed, and
/// the story player.
@MainActor
final class Browser: NSObject, PageDelegate {
    private let account: Account
    private let rules: WKContentRuleList?
    private let content: UIView
    private weak var host: RootViewController?

    private var pages: [Tab: Page] = [:]
    /// Where a tab was when its page was dropped to free memory.
    private var savedPaths: [Tab: String] = [:]
    private var current: Tab = .home
    private var detail: Page?
    /// Blank, but already running: starting WebKit is the slow part of opening a post.
    private var spare: Page?
    private let detailShade = UIView()
    private lazy var stories = StoryPlayer(browser: self)
    private var usage = ("", false)
    private var wasLoggedIn = false
    private var isClosed = false

    init(account: Account, rules: WKContentRuleList?, content: UIView, host: RootViewController) {
        self.account = account
        self.rules = rules
        self.content = content
        self.host = host
        super.init()
        detailShade.backgroundColor = .black
        detailShade.isUserInteractionEnabled = false
    }

    var presenter: UIViewController { host?.presentedViewController ?? host ?? UIViewController() }
    var hostView: UIView? { host?.view }

    func putBehind(_ view: UIView) {
        guard let host else { return }
        host.view.insertSubview(view, belowSubview: host.backdrop)
    }

    func start() { show(.home) }

    func close() {
        isClosed = true
        stories.close()
        detail?.close()
        detail = nil
        dropSpare()
        pages.values.forEach { $0.close() }
        pages = [:]
    }

    func makePage(_ role: Page.Role) -> Page {
        let page = Page(role: role, account: account, rules: rules)
        page.delegate = self
        return page
    }

    // MARK: - Tabs

    private func page(for tab: Tab) -> Page? {
        if let page = pages[tab] { return page }
        let page: Page
        switch tab {
        case .home:
            page = makePage(.home)
            page.load(AppConfig.homePath)
        case .search:
            page = makePage(.search)
            page.load(AppConfig.searchPath)
        case .messages:
            page = makePage(.messages)
            page.load("/direct/inbox/")
        case .profile:
            guard let username = host?.username else {
                pages[.home]?.run("__inr.reportProfile(); __inr.toast('Still finding your profile. Try again in a moment.')")
                return nil
            }
            page = makePage(.profile)
            page.load("/\(username)/")
        case .create:
            return nil
        }
        if let path = savedPaths.removeValue(forKey: tab), path != page.root?.path { page.load(path, asRoot: false) }
        pages[tab] = page
        return page
    }

    func show(_ tab: Tab) {
        guard let page = page(for: tab) else { return }
        for (other, old) in pages where other != tab { old.show(in: nil) }
        current = tab
        page.show(in: content)
        content.sendSubviewToBack(page.view)
        // The page opened on top belongs to the feed.
        if let detail {
            detail.show(in: tab == .home ? content : nil)
            if tab == .home { content.bringSubviewToFront(detail.view) }
        }
        host?.select(tab)
        updateBar()
    }

    func tapped(_ tab: Tab) {
        if tab == .create {
            closeDetail(animated: false)
            show(.home)
            pages[.home]?.run("__inr.create()")
            return
        }
        guard tab == current, let page = pages[tab] else {
            show(tab)
            return
        }
        // Tapped again: back to the start of the tab, then to the top, then refresh.
        if tab == .home, detail != nil {
            closeDetail(animated: true)
        } else if !page.isAtRoot, let root = page.root {
            page.load(root.path + (root.query.map { "?" + $0 } ?? ""))
        } else {
            Task {
                let scrolled = await page.call("return window.__inr ? __inr.scrollToTop() : false") as? Bool ?? false
                if !scrolled { page.reload() }
            }
        }
    }

    func openThread(_ id: String) {
        guard let safe = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return }
        stories.dismiss(animated: false)
        show(.messages)
        pages[.messages]?.load("/direct/t/\(safe)/", asRoot: false)
    }

    /// The page the user is looking at.
    private var front: Page? { current == .home ? detail ?? pages[.home] : pages[current] }

    var isShowingMessages: Bool {
        !stories.isOpen && ["inbox", "thread"].contains(front?.route ?? "")
    }

    private func updateBar() {
        guard let page = front else { return }
        // A photo from a chat is on black, up to the screen's edges.
        host?.setDark(page.overlayOpen)
        let hidden = !wasLoggedIn || page.overlayOpen || ["thread", "login", "create", "stories"].contains(page.route)
        host?.setBar(visible: !hidden)
    }

    // MARK: - A page on top of the feed

    private func push(_ path: String) {
        guard detail == nil, current == .home else { return }
        let page = spare ?? makePage(.detail)
        spare = nil
        detail = page
        page.load(path)
        detailShade.alpha = 0
        content.fill(with: detailShade)
        page.show(in: content)
        page.view.transform = CGAffineTransform(translationX: content.bounds.width, y: 0)
        page.view.layer.shadowOpacity = 0.15
        page.view.layer.shadowRadius = 8

        // Not UIScreenEdgePanGestureRecognizer: it misses swipes that start
        // slightly inside the edge, which is where thumbs start.
        let swipe = Swipe(target: self, action: #selector(swipedBack))
        swipe.maximumNumberOfTouches = 1
        swipe.delegate = self
        page.view.addGestureRecognizer(swipe)

        UIView.animate(withDuration: 0.42, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0, options: .allowUserInteraction) {
            self.slide(to: 1)
        }
    }

    private func prepareSpare(after delay: TimeInterval) {
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, !isClosed, wasLoggedIn, spare == nil, detail == nil else { return }
            let page = makePage(.detail)
            page.show(in: nil)
            page.run("0") // starts its process
            spare = page
        }
    }

    private func dropSpare() {
        spare?.close()
        spare = nil
    }

    /// 0: the feed is fully visible. 1: the opened page is.
    private func slide(to progress: CGFloat) {
        let width = content.bounds.width
        detail?.view.transform = CGAffineTransform(translationX: width * (1 - progress), y: 0)
        pages[.home]?.view.transform = CGAffineTransform(translationX: -width * 0.3 * progress, y: 0)
        detailShade.alpha = 0.12 * progress
    }

    func closeDetail(animated: Bool) {
        guard let page = detail else { return }
        let finish = {
            self.pages[.home]?.view.transform = .identity
            self.detailShade.removeFromSuperview()
            page.close()
            self.prepareSpare(after: 0.5)
        }
        guard animated else {
            detail = nil
            finish()
            updateBar()
            return
        }
        UIView.animate(withDuration: 0.36, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0) {
            self.slide(to: 0)
        } completion: { _ in finish() }
        detail = nil
        updateBar()
    }

    private func goBack() {
        guard let page = detail ?? pages[current] else { return }
        if page.webView.canGoBack, !page.isAtRoot {
            page.webView.goBack()
        } else if detail != nil {
            closeDetail(animated: true)
        } else if current != .home {
            show(.home)
        }
    }

    @objc private func swipedBack(_ gesture: Swipe) {
        let width = max(content.bounds.width, 1)
        let moved = max(0, gesture.translation(in: content).x) / width
        switch gesture.state {
        case .began:
            // Off and on again cancels a scroll in progress.
            let scrolling = detail?.webView.scrollView.panGestureRecognizer
            scrolling?.isEnabled = false
            scrolling?.isEnabled = true
        case .changed:
            slide(to: 1 - moved)
        case .ended, .cancelled, .failed:
            let travelled = gesture.travelled.x / width
            DebugLog.add("swipe back ended \(gesture.state.rawValue) at \(moved), finger at \(travelled)")
            if gesture.state == .ended, travelled > 0.4 || gesture.velocity(in: content).x > 600 {
                closeDetail(animated: true)
            } else {
                UIView.animate(withDuration: 0.25) { self.slide(to: 1) }
            }
        default:
            break
        }
    }

    // MARK: - Messages from pages

    func page(_ page: Page, sent type: String, _ body: [String: Any]) {
        guard !isClosed else { return }
        if page.role == .story {
            stories.received(type, body)
            return
        }
        switch type {
        case "route":
            loginChanged(page)
            updateBar()
        case "ready":
            guard page.role == .home else { return }
            host?.hideSplash()
            pushUsage()
            if page.loggedIn {
                stories.preload(after: 2)
                prepareSpare(after: 4)
            }
        case "terminated":
            if page === spare { dropSpare() }
            updateBar()
        case "overlay":
            updateBar()
        case "tab":
            guard let tab = Tab(name: body["value"] as? String ?? "") else { return }
            let mustReset = body["reset"] as? Bool ?? false
            if page.role == .detail { closeDetail(animated: tab == .home) }
            if tab == current { return }
            show(tab)
            // Its page has already drawn what it was leaving for.
            if mustReset, page.role != .detail, let root = page.root { page.load(root.path) }
        case "push":
            if let path = body["path"] as? String { push(path) }
        case "back":
            goBack()
        case "restore":
            page.reload()
        case "story":
            guard let username = body["username"] as? String else { return }
            let rect = (body["rect"] as? [Double]).flatMap { r in
                r.count == 4 ? page.view.convert(CGRect(x: r[0], y: r[1], width: r[2], height: r[3]), to: nil) : nil
            }
            stories.open(username, own: body["own"] as? Bool ?? false, from: rect)
        case "tray":
            stories.order = body["order"] as? [String] ?? []
        case "profile":
            guard let username = body["username"] as? String else { return }
            host?.loggedIn(username: username, picture: body["pic"] as? String)
        case "postViewed":
            host?.recordPost()
        case "menu":
            host?.showMenu()
        default:
            break
        }
    }

    private func loginChanged(_ page: Page) {
        guard page.loggedIn != wasLoggedIn else { return }
        wasLoggedIn = page.loggedIn
        DebugLog.add(wasLoggedIn ? "logged in" : "logged out")
        // Whatever the other tabs hold belongs to the old state.
        for (tab, other) in pages where other !== page {
            other.close()
            pages[tab] = nil
        }
        stories.close()
        stories = StoryPlayer(browser: self)
        if !wasLoggedIn {
            closeDetail(animated: false)
            host?.hideSplash()
            if page.role != .home { show(.home) }
        }
    }

    func pageFinishedLoading(_ page: Page) {
        if page.role == .home, page.route == "login" || page.route.isEmpty { host?.hideSplash() }
        if page.loggedIn { Task { await saveSession() } }
    }

    func saveSession() async {
        await SessionCookieStore.capture(from: account.dataStore.httpCookieStore, accountID: account.id)
    }

    // MARK: - From the app

    func showUsage(_ text: String, over: Bool) {
        usage = (text, over)
        pushUsage()
    }

    private func pushUsage() {
        guard !usage.0.isEmpty else { return }
        pages[.home]?.run("window.__inr && __inr.setUsage && __inr.setUsage(\(PageScripts.json(usage.0)), \(usage.1))")
    }

    func home(_ script: String) { pages[.home]?.run("window.__inr && \(script)") }

    /// A long absence starts over with a fresh feed, like the real app.
    func woke(after away: TimeInterval) {
        if away > 30 * 60 {
            closeDetail(animated: false)
            for tab in [Tab.search, .messages, .profile] where tab != current {
                pages.removeValue(forKey: tab)?.close()
            }
            if current != .messages { pages[.home]?.reload() }
            stories.refreshIfStale()
        }
        home("__inr.wake && __inr.wake()")
    }

    func retryFailed() {
        pages.values.forEach { $0.retryIfFailed() }
        detail?.retryIfFailed()
    }

    /// Out of memory: keep the feed and what's on screen.
    func trim() {
        for tab in [Tab.search, .messages, .profile] where tab != current {
            guard let page = pages.removeValue(forKey: tab) else { continue }
            savedPaths[tab] = page.webView.url?.path
            page.close()
        }
        stories.trim()
        dropSpare()
    }

    func setStatusBar(light: Bool) { host?.setStatusBar(light: light) }
}

extension Browser: UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard let detail, let pan = gesture as? UIPanGestureRecognizer else { return false }
        let moved = pan.translation(in: content)
        let start = pan.location(in: content).x - moved.x
        guard start < 36 else { return false }
        // Further in, the page's own back swipe goes back one page first.
        let begins = moved.x > abs(moved.y) && (!detail.webView.canGoBack || detail.isAtRoot)
        DebugLog.add("swipe back from \(Int(start)) by \(Int(moved.x)),\(Int(moved.y)): \(begins)")
        return begins
    }

    // Alongside WebKit's own recognizers, or on iOS 26 they can keep this one
    // from ever starting. The page's scrolling is stopped once it does.
    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
