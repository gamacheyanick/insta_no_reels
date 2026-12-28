#if DEBUG
import UIKit
import WebKit

/// Test builds only: names any animation that never ends, and any time the app
/// or a page stops answering.
@MainActor
enum StuckAnimations {
    private static var firstSeen: [String: Date] = [:]
    private static var reported: Set<String> = []
    private static var lastTick = Date()

    static func watch() {
        Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in MainActor.assumeIsolated { tick() } }
    }

    private static func tick() {
        let now = Date()
        if now.timeIntervalSince(lastTick) > 4 { DebugLog.add("probe: main thread was busy for \(Int(now.timeIntervalSince(lastTick)))s") }
        lastTick = now
        var running: [String: String] = [:]
        for window in windows() { visit(window.layer, path: "\(type(of: window))", into: &running) }
        for (id, what) in running {
            let since = firstSeen[id] ?? now
            firstSeen[id] = since
            if now.timeIntervalSince(since) > 8, reported.insert(id).inserted { DebugLog.add("probe: still running after 8s: \(what)") }
        }
        for id in firstSeen.keys where running[id] == nil {
            if reported.remove(id) != nil { DebugLog.add("probe: ended after \(Int(now.timeIntervalSince(firstSeen[id]!)))s: \(id.suffix(60))") }
            firstSeen[id] = nil
        }
    }

    private static func visit(_ layer: CALayer, path: String, into running: inout [String: String]) {
        let address = UInt(bitPattern: ObjectIdentifier(layer).hashValue)
        for key in layer.animationKeys() ?? [] {
            guard !key.hasPrefix("match-"), let animation = layer.animation(forKey: key) else { continue } // match-: iOS 26's glass
            running["\(address) \(key)"] = "\(key) \(type(of: animation)) \(animation.duration)s x\(animation.repeatCount) in \(path.suffix(150))"
        }
        if let scroll = layer.delegate as? UIScrollView, scroll.isDragging || scroll.isDecelerating || scroll.isZooming {
            running["\(address) scroll"] = "scrolling drag=\(scroll.isDragging) decelerate=\(scroll.isDecelerating) in \(path.suffix(150))"
        }
        if let web = layer.delegate as? WKWebView, !web.isHidden {
            let asked = Date()
            web.evaluateJavaScript("1") { _, _ in
                let took = Date().timeIntervalSince(asked)
                if took > 1 { DebugLog.add(String(format: "probe: a page took %.1fs to answer", took)) }
            }
        }
        for sub in layer.sublayers ?? [] {
            let name = sub.delegate.map { "\(type(of: $0))" } ?? "\(type(of: sub))"
            visit(sub, path: path + ">" + name, into: &running)
        }
    }

    /// The keyboard's windows too.
    private static func windows() -> [UIWindow] {
        let selector = NSSelectorFromString("allWindowsIncludingInternalWindows:onlyVisibleWindows:")
        guard let method = class_getClassMethod(UIWindow.self, selector) else { return [] }
        typealias Call = @convention(c) (AnyClass, Selector, Bool, Bool) -> NSArray?
        let call = unsafeBitCast(method_getImplementation(method), to: Call.self)
        return call(UIWindow.self, selector, true, false) as? [UIWindow] ?? []
    }
}
#endif
