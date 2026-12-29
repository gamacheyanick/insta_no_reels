import Network
import SwiftUI
import UIKit
import UserNotifications

/// The window: the current account's pages, the tab bar, and what goes over
/// them (splash, settings, daily limit).
@MainActor
final class RootViewController: UIViewController {
    private let accounts = AccountStore()
    private let usage = UsageTracker()
    private let bar = TabBar()
    private let content = UIView()
    /// Hides what has to be on screen for WebKit but not be seen.
    let backdrop = UIView()
    private let splash = SplashView()
    private var browser: Browser?
    private var barShown: NSLayoutConstraint?
    private var barHidden: NSLayoutConstraint?
    private var pendingThread: String?
    private var leftAt: Date?
    private var limitScreen: UIViewController?
    private let network = NWPathMonitor()
    private var hidReels = false
    private var storyIsOpen = false
    private var isDark = false
    private var statusStyle = UIStatusBarStyle.default

    override var preferredStatusBarStyle: UIStatusBarStyle { statusStyle }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        SessionCookieStore.removeOldCopy()

        backdrop.backgroundColor = .systemBackground
        view.fill(with: backdrop)
        for child in [content, bar] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        content.clipsToBounds = true
        view.fill(with: splash)
        let toBar = content.bottomAnchor.constraint(equalTo: bar.topAnchor)
        toBar.priority = .defaultHigh
        let toKeyboard = content.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor)
        toKeyboard.priority = .defaultHigh
        barShown = toBar
        barHidden = toKeyboard
        NSLayoutConstraint.activate([
            content.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            // Typing with the bar on screen: the keyboard covers the bar and
            // the page ends at the keyboard.
            content.bottomAnchor.constraint(lessThanOrEqualTo: view.keyboardLayoutGuide.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -TabBar.height),
        ])
        setBar(visible: false, animated: false)

        bar.onTap = { [weak self] in self?.browser?.tapped($0) }
        bar.onHoldProfile = { [weak self] in self?.showMenu() }
        usage.onChange = { [weak self] text, over in self?.browser?.showUsage(text, over: over) }
        usage.onLimitReached = { [weak self] in self?.showLimit() }
        InboxChecker.shared.onUnread = { [weak self] in self?.bar.setUnread($0) }
        InboxChecker.shared.isViewingMessages = { [weak self] in self?.browser?.isShowingMessages ?? false }
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in self?.browser?.retryFailed() }
        }
        network.start(queue: .main)
        startBrowser()
    }

    // MARK: - Account

    private func startBrowser() {
        browser?.close()
        browser = nil
        let account = accounts.current
        bar.selected = .home
        bar.setAvatar(account.picture)
        bar.setUnread(0)
        showSplash()
        Task {
            let rules = await PageScripts.ruleListLoaded()
            guard browser == nil, accounts.currentID == account.id else { return }
            let browser = Browser(account: account, rules: rules, content: content, host: self)
            self.browser = browser
            browser.start()
            usage.publish()
            if let pendingThread {
                self.pendingThread = nil
                browser.openThread(pendingThread)
            }
        }
        if UIApplication.shared.applicationState == .active {
            InboxChecker.shared.startForegroundPolling(accountID: account.id)
        }
    }

    // MARK: - App state

    func becameActive() {
        usage.setActive(true)
        InboxChecker.shared.startForegroundPolling(accountID: accounts.currentID)
        let away = leftAt.map { -$0.timeIntervalSinceNow } ?? 0
        leftAt = nil
        browser?.woke(after: away)
    }

    func resignedActive() {
        usage.setActive(false)
        InboxChecker.shared.stopForegroundPolling()
    }

    func enteredBackground() {
        leftAt = Date()
        AppDelegate.scheduleInboxRefresh()
        RefreshReminder.schedule()
    }

    override func didReceiveMemoryWarning() {
        super.didReceiveMemoryWarning()
        DebugLog.add("memory warning")
        browser?.trim()
    }

    func openThread(_ id: String) {
        if let browser { browser.openThread(id) } else { pendingThread = id }
    }

    // MARK: - From the browser

    func select(_ tab: Tab) { bar.selected = tab }

    func setBar(visible: Bool, animated: Bool = true) {
        guard visible == bar.isHidden || barShown?.isActive != visible else { return }
        // Off before on, or both would be active for a moment.
        if visible {
            barHidden?.isActive = false
            barShown?.isActive = true
        } else {
            barShown?.isActive = false
            barHidden?.isActive = true
        }
        bar.isHidden = !visible
        view.setNeedsLayout()
    }

    /// While a story is playing.
    func setStatusBar(light: Bool) {
        storyIsOpen = light
        updateStatusBar()
    }

    func setDark(_ dark: Bool) {
        guard dark != isDark else { return }
        isDark = dark
        backdrop.backgroundColor = dark ? .black : .systemBackground
        updateStatusBar()
    }

    private func updateStatusBar() {
        statusStyle = storyIsOpen || isDark ? .lightContent : .default
        setNeedsStatusBarAppearanceUpdate()
    }

    func loggedIn(username: String?, picture: String?) {
        if let username {
            accounts.setProfile(username: username, picture: picture, for: accounts.currentID)
            bar.setAvatar(picture)
        }
        Task {
            await browser?.saveSession()
            _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
            RefreshReminder.schedule()
        }
    }

    var username: String? { accounts.current.username }
    func recordPost() { usage.recordPost() }

    private func showSplash() {
        splash.alpha = 1
        splash.isHidden = false
        // However the first load goes, the splash doesn't stay.
        Task {
            try? await Task.sleep(for: .seconds(10))
            hideSplash()
        }
    }

    func hideSplash() {
        guard !splash.isHidden, splash.alpha == 1 else { return }
        UIView.animate(withDuration: 0.25) { self.splash.alpha = 0 } completion: { _ in
            if self.splash.alpha == 0 { self.splash.isHidden = true }
        }
    }

    // MARK: - Sheets

    func showMenu() {
        guard presentedViewController == nil else { return }
        hidReels = Settings.hideReelsInsideFeed
        let menu = MenuView(accounts: accounts) { [weak self] action in
            guard let self else { return }
            dismiss(animated: true)
            switch action {
            case .switchTo(let account):
                guard account.id != accounts.currentID else { return }
                accounts.switchTo(account)
                startBrowser()
            case .add:
                accounts.addAccount()
                startBrowser()
            case .remove:
                browser?.close()
                browser = nil
                accounts.removeCurrent()
                startBrowser()
            case .close:
                menuClosed()
            }
        }
        let sheet = UIHostingController(rootView: menu)
        sheet.presentationController?.delegate = self // swiped away
        sheet.sheetPresentationController?.detents = [.medium(), .large()]
        sheet.sheetPresentationController?.prefersGrabberVisible = true
        present(sheet, animated: true)
    }

    private func menuClosed() {
        // The setting is built into the pages, so they have to be rebuilt.
        if hidReels != Settings.hideReelsInsideFeed { startBrowser() }
        usage.publish()
    }

    private func showLimit() {
        guard limitScreen == nil else { return }
        let screen = UIHostingController(rootView: LimitView(minutes: Settings.dailyLimit, onMore: { [weak self] in
            guard let self else { return }
            usage.allowMore(minutes: 5)
            limitScreen?.dismiss(animated: true)
            limitScreen = nil
        }, onLeave: {
            // Same as going to the Home Screen.
            UIControl().sendAction(#selector(URLSessionTask.suspend), to: UIApplication.shared, for: nil)
        }))
        screen.modalPresentationStyle = .fullScreen
        limitScreen = screen
        let show = { self.present(screen, animated: true) }
        if presentedViewController != nil { dismiss(animated: false, completion: show) } else { show() }
    }
}

extension RootViewController: UIAdaptivePresentationControllerDelegate {
    func presentationControllerDidDismiss(_ controller: UIPresentationController) { menuClosed() }
}

/// "Open SideStore and refresh", every five days, for free Apple IDs whose
/// apps stop opening after seven.
enum RefreshReminder {
    static func schedule() {
        let center = UNUserNotificationCenter.current()
        guard Settings.refreshReminder else {
            center.removePendingNotificationRequests(withIdentifiers: ["refresh"])
            return
        }
        center.getPendingNotificationRequests { pending in
            // Leave a running one alone, or opening the app would keep putting it off.
            guard !pending.contains(where: { $0.identifier == "refresh" }) else { return }
            let content = UNMutableNotificationContent()
            content.title = "Keep InstaNoReels working"
            content.body = "Turn on the SideStore VPN, close SideStore fully, reopen it and tap Refresh All. Tap here to open it."
            content.sound = .default
            content.userInfo = ["sideStore": true]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 5 * 24 * 3600, repeats: true)
            center.add(UNNotificationRequest(identifier: "refresh", content: content, trigger: trigger))
        }
    }
}

private final class SplashView: UIView {
    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = UIColor(named: "LaunchBackground") ?? .systemBackground
        let logo = UIImageView(image: UIImage(named: "SplashLogo"))
        logo.contentMode = .scaleAspectFit
        logo.layer.cornerRadius = 20
        logo.clipsToBounds = true
        logo.translatesAutoresizingMaskIntoConstraints = false
        addSubview(logo)
        NSLayoutConstraint.activate([
            logo.centerXAnchor.constraint(equalTo: centerXAnchor),
            logo.centerYAnchor.constraint(equalTo: centerYAnchor),
            logo.widthAnchor.constraint(equalToConstant: 84),
            logo.heightAnchor.constraint(equalToConstant: 84),
        ])
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
}
