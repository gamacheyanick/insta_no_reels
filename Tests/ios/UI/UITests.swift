import XCTest

/// Drives the real app against the mock site (Tests/mock) and saves what it
/// looks like at each step.
final class UITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        // Now and then on iOS 18, XCTest stops hearing that animations ended
        // and waits 60 s at each step, though the app is idle and answers.
        // Everything is still checked; the workflow warns when it happens.
        executionTimeAllowance = 25 * 60
        app.launchEnvironment["INR_BASE_URL"] = "http://localhost:8787"
        addUIInterruptionMonitor(withDescription: "permissions") { alert in
            guard alert.buttons["Allow"].exists else { return false }
            alert.buttons["Allow"].tap()
            return true
        }
        app.launch()
        logInIfNeeded()
    }

    // MARK: - Helpers

    private var web: XCUIElement { app.webViews.firstMatch }
    private func tab(_ name: String) -> XCUIElement { app.buttons["tab-" + name] }
    private func text(_ label: String) -> XCUIElement { app.webViews.staticTexts[label].firstMatch }

    /// A row or label by how it starts: links read as one element with everything in them.
    private func item(_ start: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", start)).firstMatch
    }

    private func shot(_ name: String) {
        guard let folder = ProcessInfo.processInfo.environment["SHOTS"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png"))
    }

    private func expect(_ element: XCUIElement, _ what: String, _ seconds: TimeInterval = 15, line: UInt = #line) {
        if element.waitForExistence(timeout: seconds) { return }
        shot("FAILED-\(line)")
        XCTFail("missing: \(what)", line: line)
    }

    private func expectGone(_ element: XCUIElement, _ what: String, line: UInt = #line) {
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        if XCTWaiter.wait(for: [gone], timeout: 8) == .completed { return }
        shot("FAILED-\(line)")
        XCTFail("still there: \(what)", line: line)
    }

    /// Waits until it stops moving. A tap goes to where it was when asked.
    private func settle(_ element: XCUIElement) {
        var last = CGRect.null
        for _ in 0..<20 where element.frame != last {
            last = element.frame
            usleep(400_000)
        }
    }

    private func logInIfNeeded() {
        let button = app.webViews.buttons["Log in"].firstMatch
        let home = tab("home")
        for _ in 0..<60 where !button.exists && !home.exists { usleep(300_000) }
        if button.exists {
            shot("01-login")
            XCTAssertFalse(home.isHittable, "tab bar on the login page")
            button.tap()
        }
        expect(home, "tab bar")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        if springboard.buttons["Allow"].waitForExistence(timeout: 4) { springboard.buttons["Allow"].tap() }
        expect(app.webViews.buttons["Your story"].firstMatch, "story row")
    }

    private var player: XCUIElement { app.otherElements["story-player"] }

    // MARK: - Tests

    func test1HomeOpensPostAndComesBackToTheSamePlace() {
        shot("02-home")
        XCTAssertFalse(text("REELS").exists)
        web.swipeUp(velocity: .slow)
        let comments = app.webViews.links["View all 12 comments"].firstMatch
        expect(comments, "a post's comments")
        for _ in 0..<4 where !comments.isHittable { web.swipeUp(velocity: .slow) }
        shot("03-scrolled")
        let before = comments.frame.minY
        // From the very edge, slightly inside it, and in between. All are
        // tried, so a failure shows which ones work.
        var stuck: [Double] = []
        for start in [0.002, 0.05, 0.02] {
            comments.tap()
            expect(text("Comments"), "comments page")
            sleep(1)
            shot("04-comments")
            app.coordinate(withNormalizedOffset: CGVector(dx: start, dy: 0.5))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
            let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: text("Comments"))
            if XCTWaiter.wait(for: [gone], timeout: 8) != .completed {
                shot("FAILED-swipe-\(start)")
                stuck.append(start)
                tab("home").tap() // closes it
                expectGone(text("Comments"), "comments page after tapping Home")
            }
            XCTAssertEqual(comments.frame.minY, before, accuracy: 2, "the feed moved")
        }
        XCTAssertEqual(stuck, [], "swiping back did nothing from here")
        shot("05-back-in-feed")
    }

    func test2Stories() {
        sleep(5) // the player loads quietly behind the feed
        app.webViews.buttons["maya.films"].firstMatch.tap()
        let next = app.webViews.buttons["Next"].firstMatch
        expect(next, "story player")
        sleep(1)
        shot("06-story")
        XCTAssertFalse(tab("home").isHittable, "tab bar over a story")
        next.tap()
        expect(text("theo_runs"), "the next person")
        shot("07-next-person")
        // Swipe to the next person, over an ad.
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
        from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5)))
        expect(text("lina.bakes"), "swiped to the next person")
        sleep(1)
        shot("08-swiped")
        // Reply field above the keyboard.
        app.webViews.textFields.firstMatch.tap()
        expect(app.keyboards.firstMatch, "keyboard")
        sleep(2)
        shot("09-reply")
        XCTAssertTrue(app.keyboards.firstMatch.exists)
        XCTAssertLessThanOrEqual(app.webViews.textFields.firstMatch.frame.maxY, app.keyboards.firstMatch.frame.minY + 1)
        // Swipe down to close.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)))
        expect(app.webViews.buttons["Your story"].firstMatch, "feed after closing")
        let hittable = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: tab("home"))
        XCTAssertEqual(XCTWaiter.wait(for: [hittable], timeout: 6), .completed)
        sleep(1)
        shot("10-after-stories")
        // And straight into another one.
        app.webViews.buttons["Your story"].firstMatch.swipeLeft()
        app.webViews.buttons["nadia_draws"].firstMatch.tap()
        expect(next, "second story")
        app.webViews.buttons["Close"].firstMatch.exists ? app.webViews.buttons["Close"].firstMatch.tap() : app.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.1)).tap()
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: tab("home"))], timeout: 8), .completed)
    }

    func test3Messages() {
        tab("messages").tap()
        expect(text("Your note"), "inbox")
        sleep(1)
        shot("11-inbox")
        item("theo_runs").tap()
        expect(app.webViews.textFields.firstMatch, "message field")
        XCTAssertFalse(tab("home").isHittable, "tab bar in a chat")
        shot("12-chat")
        app.webViews.textFields.firstMatch.tap()
        expect(app.keyboards.firstMatch, "keyboard")
        sleep(2)
        shot("13-chat-keyboard")
        XCTAssertLessThanOrEqual(app.webViews.textFields.firstMatch.frame.maxY, app.keyboards.firstMatch.frame.minY + 1)
        // Over and over: correcting WebKit's scrolling here once froze a chat.
        for _ in 0..<4 {
            settle(text("nice one")) // everything slides up with the keyboard
            text("nice one").tap()
            expectGone(app.keyboards.firstMatch, "keyboard after tapping the chat")
            settle(app.webViews.textFields.firstMatch) // it slides down with the keyboard
            app.webViews.textFields.firstMatch.tap()
            expect(app.keyboards.firstMatch, "keyboard again")
        }
        settle(app.webViews.textFields.firstMatch)
        app.webViews.textFields.firstMatch.typeText("on my way\n")
        let photo = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Use the mobile app'")).firstMatch
        if app.keyboards.firstMatch.exists { app.webViews.staticTexts["nice one"].firstMatch.tap() }
        settle(photo)
        photo.tap()
        expect(app.webViews.buttons["Close photo"].firstMatch, "disappearing photo")
        sleep(1)
        shot("14-photo")
        app.webViews.buttons["Close photo"].firstMatch.tap()
    }

    func test4SearchProfileCreateMenu() {
        tab("search").tap()
        let field = app.webViews.searchFields.firstMatch
        expect(field, "search box")
        expect(app.webViews.buttons["Cancel"].firstMatch, "focused search")
        shot("15-search")
        field.tap()
        field.typeText("ma")
        expect(item("marc_andre88"), "results")
        XCTAssertFalse(item("#mareels").exists)
        shot("16-results")
        item("marc_andre88").tap()
        expect(item("128 posts"), "profile from search")
        shot("17-profile")
        tab("profile").tap()
        expect(item("128 posts"), "own profile")
        shot("18-own-profile")
        tab("create").tap()
        expect(item("Create new post"), "create")
        shot("19-create")
        tab("home").tap()
        app.terminate()
        app.launch()
        expect(app.webViews.buttons["Accounts and settings"].firstMatch, "still logged in after a restart")
        app.webViews.buttons["Accounts and settings"].firstMatch.tap()
        expect(app.navigationBars["InstaNoReels"], "menu")
        sleep(1)
        shot("20-menu")
        app.buttons["Done"].tap()
    }

    func test5NoConnection() {
        app.terminate()
        app.launchEnvironment["INR_BASE_URL"] = "http://localhost:8799"
        app.launch()
        expect(app.buttons["retry"], "no connection screen", 20)
        sleep(1)
        shot("21-offline")
    }

    /// The app stops for 1.2 s in the middle of every swipe.
    func test6SwipesWhileBusy() {
        app.terminate()
        app.launchEnvironment["INR_BUSY_SWIPES"] = "1"
        app.launch()
        let comments = app.webViews.links["View all 12 comments"].firstMatch
        expect(comments, "a post's comments")
        for _ in 0..<5 where !comments.isHittable { web.swipeUp(velocity: .slow) }
        comments.tap()
        expect(text("Comments"), "comments page")
        sleep(1)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
        expectGone(text("Comments"), "comments page after swiping back")

        tab("home").tap() // to the top
        settle(app.webViews.buttons["maya.films"].firstMatch)
        app.webViews.buttons["maya.films"].firstMatch.tap()
        expect(app.webViews.buttons["Next"].firstMatch, "story player")
        sleep(1)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
            .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)))
        expect(app.webViews.buttons["Your story"].firstMatch, "feed after closing")
    }
}
