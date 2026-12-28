import UIKit
import UIKit.UIGestureRecognizerSubclass

/// A pan that knows where the finger really went. On iOS 26, about 1 in 50
/// swipes back from the very edge ended with UIPanGestureRecognizer having
/// counted only the first few points (17 of 361), and the page slid back. Why
/// is not known; a busy app alone doesn't do it (test6SwipesWhileBusy).
final class Swipe: UIPanGestureRecognizer {
    private weak var finger: UITouch?
    private var start = CGPoint.zero
    private var last = CGPoint.zero

    /// From where the finger landed to where it is or was lifted.
    var travelled: CGPoint { CGPoint(x: last.x - start.x, y: last.y - start.y) }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        if numberOfTouches == 0, let touch = touches.first {
            finger = touch
            start = touch.location(in: nil)
            last = start
        }
        super.touchesBegan(touches, with: event)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        follow(touches)
        super.touchesMoved(touches, with: event)
        #if DEBUG
        // For the test of swiping while the app is busy.
        if state == .began, ProcessInfo.processInfo.environment["INR_BUSY_SWIPES"] != nil { Thread.sleep(forTimeInterval: 1.2) }
        #endif
    }

    // Before the action runs, which super starts.
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        follow(touches)
        super.touchesEnded(touches, with: event)
    }

    private func follow(_ touches: Set<UITouch>) {
        guard let finger, touches.contains(finger) else { return }
        last = finger.location(in: nil)
    }
}
