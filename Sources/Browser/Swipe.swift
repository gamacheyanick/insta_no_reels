import UIKit
import UIKit.UIGestureRecognizerSubclass

/// A pan that knows where the finger really went. When the app is busy during
/// a quick swipe, UIPanGestureRecognizer can end with only its first few
/// points counted, and the swipe looks like it did nothing.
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
