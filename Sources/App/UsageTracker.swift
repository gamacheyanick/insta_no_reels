import Foundation

/// Time in the app and posts scrolled past: for this sitting (the counter in
/// the header) and for the day (the optional limit).
@MainActor
final class UsageTracker {
    /// Text for the header's counter, and whether it should be red.
    var onChange: ((String, Bool) -> Void)?
    var onLimitReached: (() -> Void)?

    static let postsWarning = 15

    private let defaults: UserDefaults
    private let now: () -> Date
    private var sessionSeconds: TimeInterval = 0
    private(set) var posts = 0
    private var activeSince: Date?
    private var leftAt: Date?
    private var timer: Timer?

    init(defaults: UserDefaults = .standard, now: @escaping () -> Date = Date.init) {
        self.defaults = defaults
        self.now = now
    }

    func setActive(_ active: Bool) {
        if active {
            guard activeSince == nil else { return }
            // Half an hour away starts a new sitting.
            if let leftAt, now().timeIntervalSince(leftAt) > 30 * 60 {
                sessionSeconds = 0
                posts = 0
            }
            activeSince = now()
            timer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.tick() }
            }
        } else {
            bank()
            activeSince = nil
            leftAt = now()
            timer?.invalidate()
            timer = nil
        }
        publish()
    }

    func recordPost() {
        posts += 1
        publish()
    }

    func tick() {
        bank()
        publish()
    }

    // MARK: - Today

    private var dayKey: String {
        let day = Calendar.current.dateComponents([.year, .month, .day], from: now())
        return "\(day.year ?? 0)-\(day.month ?? 0)-\(day.day ?? 0)"
    }

    private(set) var todaySeconds: TimeInterval {
        get { defaults.string(forKey: "usageDay") == dayKey ? defaults.double(forKey: "usageSeconds") : 0 }
        set {
            defaults.set(dayKey, forKey: "usageDay")
            defaults.set(newValue, forKey: "usageSeconds")
        }
    }

    private var extraMinutes: Int {
        get { defaults.string(forKey: "extraDay") == dayKey ? defaults.integer(forKey: "extraMinutes") : 0 }
        set {
            defaults.set(dayKey, forKey: "extraDay")
            defaults.set(newValue, forKey: "extraMinutes")
        }
    }

    var isOverLimit: Bool {
        Settings.dailyLimit > 0 && todaySeconds >= Double((Settings.dailyLimit + extraMinutes) * 60)
    }

    /// "5 more minutes", counted from now rather than from the limit.
    func allowMore(minutes: Int) {
        bank()
        extraMinutes = max(0, Int((todaySeconds / 60).rounded(.up)) - Settings.dailyLimit) + minutes
    }

    // MARK: -

    /// Moves the time since the last call into both totals.
    private func bank() {
        guard let since = activeSince else { return }
        // Never negative, and never a jump from the clock being changed.
        let elapsed = min(max(0, now().timeIntervalSince(since)), 60)
        sessionSeconds += elapsed
        todaySeconds += elapsed
        activeSince = now()
    }

    var text: String {
        let minutes = Int(sessionSeconds / 60)
        let time = minutes >= 60 ? "\(minutes / 60)h \(minutes % 60)m" : "\(minutes)m"
        let extra = max(0, posts - Self.postsWarning) / Self.postsWarning
        return "\(time) · \(posts)" + String(repeating: "!", count: min(extra, 5))
    }

    func publish() {
        onChange?(text, posts > Self.postsWarning)
        if activeSince != nil, isOverLimit { onLimitReached?() }
    }
}
