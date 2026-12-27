import UIKit

/// Presents Instagram's own story player full screen. Its page is loaded
/// ahead of time and kept out of sight, so a story opens at once and plays on
/// from person to person exactly as it does on instagram.com. This adds what
/// the site can't do itself: growing out of the ring, and the swipes.
@MainActor
final class StoryPlayer: NSObject {
    private unowned let browser: Browser
    private var page: Page?
    private let container = UIView()
    private let stage = UIView()
    private var wanted: (username: String, own: Bool)?
    private var showing: String?
    private var isOpening = false
    private var closeTask: Task<Void, Never>?
    private var timeout: Task<Void, Never>?
    private var origin: CGRect?

    /// The story row's order, for swiping between people.
    var order: [String] = []
    private(set) var isOpen = false

    init(browser: Browser) {
        self.browser = browser
        super.init()
        container.backgroundColor = .black
        container.accessibilityIdentifier = "story-player"
        stage.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(stage)
        let bottom = stage.bottomAnchor.constraint(equalTo: container.keyboardLayoutGuide.topAnchor)
        NSLayoutConstraint.activate([
            stage.topAnchor.constraint(equalTo: container.safeAreaLayoutGuide.topAnchor),
            stage.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            stage.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            bottom,
        ])
        let pan = UIPanGestureRecognizer(target: self, action: #selector(panned))
        pan.delegate = self
        container.addGestureRecognizer(pan)
    }

    // MARK: - The page

    func preload(after delay: TimeInterval) {
        guard page == nil else { return }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, page == nil else { return }
            loadPage()
        }
    }

    private func loadPage() {
        guard let hostView = browser.hostView else { return }
        let page = browser.makePage(.story)
        self.page = page
        page.show(in: stage)
        page.load("/")
        if !isOpen {
            // In the window but underneath: WebKit only loads what it
            // believes is on screen.
            hostView.insertSubview(container, at: 0)
            container.frame = hostView.bounds
            container.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        }
    }

    func close() {
        closeTask?.cancel()
        timeout?.cancel()
        wanted = nil
        page?.close()
        page = nil
        container.removeFromSuperview()
        if isOpen {
            isOpen = false
            browser.setStatusBar(light: false)
        }
    }

    func trim() {
        guard !isOpen else { return }
        page?.close()
        page = nil
        container.removeFromSuperview()
    }

    func refreshIfStale() {
        guard !isOpen, let page, page.loadedAt.timeIntervalSinceNow < -10 * 60 else { return }
        page.show(in: stage)
        page.load("/")
    }

    // MARK: - Opening

    func open(_ username: String, own: Bool, from rect: CGRect?) {
        guard !isOpen, let hostView = browser.hostView else { return }
        isOpen = true
        origin = rect
        if page == nil || page?.webView.url == nil { page?.close(); loadPage() }
        page?.show(in: stage)
        container.frame = hostView.bounds
        container.transform = .identity
        hostView.addSubview(container)
        hostView.endEditing(true)
        browser.setStatusBar(light: true)
        container.layer.cornerRadius = 40
        container.clipsToBounds = true
        container.alpha = 0
        container.transform = shrunk
        UIView.animate(withDuration: 0.34, delay: 0, usingSpringWithDamping: 0.9, initialSpringVelocity: 0) {
            self.container.alpha = 1
            self.container.transform = .identity
            self.container.layer.cornerRadius = 0
        }
        play(username, own: own)
    }

    /// The whole screen scaled down to the tapped ring.
    private var shrunk: CGAffineTransform {
        guard let origin, let bounds = browser.hostView?.bounds else { return CGAffineTransform(scaleX: 0.9, y: 0.9) }
        return CGAffineTransform(translationX: origin.midX - bounds.midX, y: origin.midY - bounds.midY).scaledBy(x: 0.18, y: 0.1)
    }

    private func play(_ username: String, own: Bool) {
        wanted = (username, own)
        closeTask?.cancel()
        timeout?.cancel()
        timeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            guard !Task.isCancelled, let self, isOpen, showing == nil else { return }
            DebugLog.add("story didn't open: \(username)")
            dismiss(animated: true)
            browser.home("__inr.toast(\"Couldn't open this story.\")")
        }
        if page?.isReady == true { openWanted() } // otherwise when "ready" arrives
    }

    private func openWanted() {
        guard let page, let wanted else { return }
        self.wanted = nil
        isOpening = true
        showing = nil
        Task {
            // No answer: the page moved on to the story's own address, which
            // is one of the ways it opens.
            let how = await page.call(
                "return await __inr.openStory(name, own, order)",
                ["name": wanted.username, "own": wanted.own, "order": order]
            ) as? String
            DebugLog.add("story opened: \(how ?? "by link")")
            isOpening = false
        }
    }

    func received(_ type: String, _ body: [String: Any]) {
        switch type {
        case "ready":
            if wanted != nil { openWanted() } else if !isOpen { settle() }
        case "storyContinues":
            closeTask?.cancel()
            isOpening = true
            showing = nil
            Task {
                try? await Task.sleep(for: .seconds(3))
                isOpening = false
            }
        case "route":
            let path = body["path"] as? String ?? ""
            let parts = path.split(separator: "/").map(String.init)
            if parts.first == "stories", parts.count > 1 {
                closeTask?.cancel()
                if showing != parts[1] {
                    showing = parts[1]
                    browser.home("__inr.storyShown && __inr.storyShown(\(PageScripts.json(parts[1])))")
                }
            } else if isOpen, !isOpening, showing != nil {
                // Finished, or closed with the ×. (A moment's grace: a story
                // opened by link announces the next person just after.)
                closeTask = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(0.15))
                    guard !Task.isCancelled else { return }
                    self?.dismiss(animated: true)
                }
            }
        case "terminated":
            if isOpen { dismiss(animated: true) }
        default:
            break
        }
    }

    /// Loaded and not needed yet: off screen, so it costs nothing.
    private func settle() {
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.5))
            guard let self, !isOpen else { return }
            page?.show(in: nil)
            container.removeFromSuperview()
        }
    }

    // MARK: - Closing

    func dismiss(animated: Bool) {
        guard isOpen else { return }
        isOpen = false
        wanted = nil
        isOpening = false
        timeout?.cancel()
        closeTask?.cancel()
        browser.setStatusBar(light: false)
        browser.home("__inr.storiesClosed && __inr.storiesClosed()")
        let page = self.page
        Task {
            _ = await page?.call("return await __inr.closeStory()")
            showing = nil
            guard let page, !isOpen, self.page === page else { return }
            if page.route == "stories" { page.load("/") } else { refreshIfStale() }
            settle()
        }
        let finish = {
            guard !self.isOpen else { return }
            self.container.transform = .identity
            self.container.alpha = 1
            self.container.layer.cornerRadius = 0
            // Back underneath rather than out, while it tidies up.
            if let hostView = self.browser.hostView { hostView.insertSubview(self.container, at: 0) }
        }
        guard animated else { finish(); return }
        container.clipsToBounds = true
        UIView.animate(withDuration: 0.26, delay: 0, options: .curveEaseIn) {
            self.container.transform = self.shrunk
            self.container.layer.cornerRadius = 40
            self.container.alpha = 0
        } completion: { _ in finish() }
    }

    // MARK: - Swipes

    @objc private func panned(_ gesture: UIPanGestureRecognizer) {
        let moved = gesture.translation(in: container.superview)
        let speed = gesture.velocity(in: container.superview)
        let vertical = abs(moved.y) >= abs(moved.x)
        switch gesture.state {
        case .changed:
            guard moved.y > 0, vertical else { return }
            let scale = max(0.6, 1 - moved.y / 1200)
            container.transform = CGAffineTransform(translationX: moved.x * 0.4, y: moved.y * 0.7).scaledBy(x: scale, y: scale)
            container.layer.cornerRadius = min(40, moved.y / 4)
            container.clipsToBounds = true
        case .ended where vertical && (moved.y > 130 || (moved.y > 30 && speed.y > 700)):
            dismiss(animated: true)
        case .ended where !vertical && abs(moved.x) > 60:
            step(moved.x < 0 ? 1 : -1)
            fallthrough
        case .ended, .cancelled, .failed:
            UIView.animate(withDuration: 0.25) {
                self.container.transform = .identity
                self.container.layer.cornerRadius = 0
            }
        default:
            break
        }
    }

    /// Sideways: the next or previous person.
    private func step(_ direction: Int) {
        guard !isOpening, let showing, let index = order.firstIndex(of: showing) else { return }
        let target = index + direction
        guard order.indices.contains(target) else {
            if direction > 0 { dismiss(animated: true) }
            return
        }
        // The old story slides off while the next one opens underneath.
        if let shot = stage.snapshotView(afterScreenUpdates: false) {
            shot.frame = stage.frame
            container.addSubview(shot)
            UIView.animate(withDuration: 0.32, delay: 0.05, options: .curveEaseInOut) {
                shot.transform = CGAffineTransform(translationX: -CGFloat(direction) * self.container.bounds.width, y: 0)
            } completion: { _ in shot.removeFromSuperview() }
        }
        play(order[target], own: false)
    }
}

extension StoryPlayer: UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard isOpen, let pan = gesture as? UIPanGestureRecognizer else { return false }
        let speed = pan.velocity(in: container)
        return speed.y > abs(speed.x) || abs(speed.x) > abs(speed.y) * 1.5
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
