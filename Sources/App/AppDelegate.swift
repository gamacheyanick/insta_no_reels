import BackgroundTasks
import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    static let refreshTaskID = "com.personal.instanoreels.inboxcheck"

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        #if DEBUG
        StuckAnimations.watch()
        #endif
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTaskID, using: .main) { task in
            guard let refresh = task as? BGAppRefreshTask else {
                task.setTaskCompleted(success: false)
                return
            }
            self.handleInboxRefresh(refresh)
        }
        return true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    static func scheduleInboxRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTaskID)
        request.earliestBeginDate = Date(timeIntervalSinceNow: AppConfig.inboxBackgroundInterval)
        try? BGTaskScheduler.shared.submit(request)
    }

    private func handleInboxRefresh(_ task: BGAppRefreshTask) {
        Self.scheduleInboxRefresh()
        let work = Task { @MainActor in
            await InboxChecker.shared.check(accountID: AccountStore.persistedCurrentID)
            // Exactly one of this and the expiration handler may report.
            if !Task.isCancelled { task.setTaskCompleted(success: true) }
        }
        task.expirationHandler = {
            work.cancel()
            task.setTaskCompleted(success: false)
        }
    }

    // MARK: - Notifications

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound, .badge]
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse
    ) async {
        let info = response.notification.request.content.userInfo
        let threadID = info["threadID"] as? String
        let opensSideStore = info["sideStore"] != nil
        await MainActor.run {
            if let threadID {
                SceneDelegate.openThread(threadID)
            } else if opensSideStore, let url = URL(string: "sidestore://") {
                UIApplication.shared.open(url)
            }
        }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private static weak var root: RootViewController?
    private static var pendingThread: String?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        let root = RootViewController()
        window.rootViewController = root
        window.makeKeyAndVisible()
        self.window = window
        Self.root = root
        if let thread = Self.pendingThread {
            Self.pendingThread = nil
            root.openThread(thread)
        }
    }

    /// A tapped notification can arrive before the window exists.
    static func openThread(_ id: String) {
        if let root { root.openThread(id) } else { pendingThread = id }
    }

    func sceneDidBecomeActive(_ scene: UIScene) { Self.root?.becameActive() }
    func sceneWillResignActive(_ scene: UIScene) { Self.root?.resignedActive() }
    func sceneDidEnterBackground(_ scene: UIScene) { Self.root?.enteredBackground() }
}
