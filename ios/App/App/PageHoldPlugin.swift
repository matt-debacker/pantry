import Capacitor

/// Keeps the page still while a sheet is open. When the keyboard opens, the web view scrolls the
/// page to center the field being typed in, using where the field was before the sheet made room
/// for the keyboard. That throws the sheet up and down, and the web app can't prevent it.
@objc(PageHoldPlugin)
public class PageHoldPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PageHoldPlugin"
    public let jsName = "PageHold"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]

    private var held: CGPoint?
    private var observation: NSKeyValueObservation?

    @objc func set(_ call: CAPPluginCall) {
        let hold = call.getBool("held") ?? false
        DispatchQueue.main.async {
            if hold { self.hold() } else { self.release() }
            call.resolve()
        }
    }

    private func hold() {
        guard observation == nil, let scrollView = webView?.scrollView else { return }
        held = scrollView.contentOffset
        observation = scrollView.observe(\.contentOffset) { [weak self] scrollView, _ in
            self?.putBack(scrollView)
        }
    }

    private func release() {
        observation = nil
        held = nil
    }

    private func putBack(_ scrollView: UIScrollView) {
        // Someone who has zoomed in needs to be able to move around.
        guard let held, scrollView.zoomScale <= scrollView.minimumZoomScale + 0.01 else { return }
        // The page may have been scrolled further than it goes without the keyboard.
        let inset = scrollView.adjustedContentInset
        let lowest = max(-inset.top, scrollView.contentSize.height + inset.bottom - scrollView.bounds.height)
        let target = CGPoint(x: held.x, y: min(held.y, lowest))
        let offset = scrollView.contentOffset
        // Setting the offset calls this again, so an offset that is already right is left alone.
        if abs(offset.x - target.x) > 0.5 || abs(offset.y - target.y) > 0.5 {
            scrollView.contentOffset = target
        }
    }
}
