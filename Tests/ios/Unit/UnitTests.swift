@testable import InstaNoReels
import XCTest

@MainActor
final class UnitTests: XCTestCase {
    private var clock = Date(timeIntervalSince1970: 1_800_000_000)
    private var defaults: UserDefaults!

    override func setUp() async throws {
        defaults = UserDefaults(suiteName: "test")
        defaults.removePersistentDomain(forName: "test")
        Settings.dailyLimit = 0
    }

    func testTimeAndPosts() {
        let usage = UsageTracker(defaults: defaults, now: { self.clock })
        usage.setActive(true)
        for _ in 0..<12 { clock += 10; usage.tick() }
        for _ in 0..<31 { usage.recordPost() }
        XCTAssertEqual(usage.text, "2m · 31!")
        usage.setActive(false)
        clock += 31 * 60
        usage.setActive(true)
        XCTAssertEqual(usage.text, "0m · 0")
        XCTAssertEqual(usage.todaySeconds, 120, accuracy: 1)
        clock += 24 * 3600
        XCTAssertEqual(usage.todaySeconds, 0)
        usage.setActive(false)
    }

    func testLimitAndFiveMoreMinutes() {
        Settings.dailyLimit = 1
        defer { Settings.dailyLimit = 0 }
        let usage = UsageTracker(defaults: defaults, now: { self.clock })
        var reached = 0
        usage.onLimitReached = { reached += 1 }
        usage.setActive(true)
        clock += 50; usage.tick()
        XCTAssertEqual(reached, 0)
        clock += 15; usage.tick()
        XCTAssertEqual(reached, 1)
        usage.allowMore(minutes: 5)
        XCTAssertFalse(usage.isOverLimit)
        for _ in 0..<7 { clock += 60; usage.tick() }
        XCTAssertTrue(usage.isOverLimit)
        usage.setActive(false)
    }

    func testInboxUsesTheLinkID() throws {
        let json = #"{"inbox":{"unseen_count":1,"threads":[{"thread_id":"340","thread_v2_id":77,"thread_title":"a","users":[{"pk":5,"username":"a"}],"last_permanent_item":{"item_id":"1","user_id":5,"timestamp":"9","item_type":"text","text":"hey"}}]}}"#
        let thread = try XCTUnwrap(InboxSnapshot(data: Data(json.utf8))?.threads.first)
        XCTAssertEqual(thread.id, "340")
        XCTAssertEqual(thread.linkID, "77")
        XCTAssertEqual(IncomingMessage(thread: thread, item: try XCTUnwrap(thread.lastItem)).preview, "hey")
    }

    func testKeychainRoundTrip() async {
        SessionCookieStore.remove(accountID: "t")
        XCTAssertNil(SessionCookieStore.load(accountID: "t"))
    }

    func testRulesCompileAndScriptsLoad() async {
        let rules = await PageScripts.ruleListLoaded()
        XCTAssertNotNil(rules)
        XCTAssertGreaterThan(PageScripts.scripts(for: .home).map(\.source.count).reduce(0, +), 20_000)
        XCTAssertEqual(PageScripts.json("a\"b"), #""a\"b""#)
    }

    func testUserAgentLooksLikeSafari() {
        XCTAssertTrue(AppConfig.userAgent.contains("iPhone"))
        XCTAssertTrue(AppConfig.userAgent.contains("Safari/604.1"))
        XCTAssertTrue(AppConfig.isInstagram(URL(string: "https://www.instagram.com/p/a/")!))
        XCTAssertFalse(AppConfig.isInstagram(URL(string: "https://notinstagram.com/")!))
    }
}
