import Capacitor

/// Keeps the page still while a sheet is open. When the keyboard opens, the web view scrolls the
/// page to center the field being typed in, using where the field was before the sheet made room
/// for the keyboard. That throws the sheet up and down, and the web app can't prevent it.
///
/// Also sends a "keyboard" event with how much of the page the keyboard covers. A hardware
/// keyboard's toolbar doesn't always shrink the page's visible area, so the web app can't measure it.
@objc(PageHoldPlugin)
public class PageHoldPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PageHoldPlugin"
    public let jsName = "PageHold"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]

    private var held: CGPoint?
    private var observation: NSKeyValueObservation?

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(keyboardDidShow),
            name: UIResponder.keyboardDidShowNotification, object: nil)
        center.addObserver(
            self, selector: #selector(keyboardWillHide),
            name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    @objc private func keyboardDidShow(_ notification: Notification) {
        guard let webView, let screen = webView.window?.screen,
            let frame = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
        else { return }
        var keyboard = webView.convert(frame, from: screen.coordinateSpace)
        // For the toolbar on its own iOS reports a keyboard of no height, so the toolbar is
        // measured where it is: on the field being typed in.
        if frame.height == 0,
            let toolbar = webView.scrollView.subviews.first(where: { $0.isFirstResponder })?
                .inputAccessoryView, toolbar.window != nil
        {
            keyboard = webView.convert(toolbar.bounds, from: toolbar)
        }
        tell(covered: max(0, webView.bounds.maxY - keyboard.minY))
    }

    @objc private func keyboardWillHide(_ notification: Notification) {
        tell(covered: 0)
    }

    private func tell(covered: CGFloat) {
        notifyListeners("keyboard", data: ["covered": covered])
    }

    @objc func set(_ call: CAPPluginCall) {
        let hold = call.getBool("held") ?? false
        DispatchQueue.main.async {
            if hold { self.hold() } else { self.release() }
            call.resolve()
        }
    }

    private func hold() {
        guard observation == nil, let scrollView = webView?.scrollView else { return }
        // With the keyboard open the page can be scrolled further than it goes without it, and iOS
        // moves it back as the keyboard closes, a frame before the sheet can follow. So it is moved
        // back now, behind the sheet.
        // No bottom inset is added, unlike in putBack: the aim is where the page rests with the
        // keyboard closed, and Capacitor's web view adds no inset of its own (`never`).
        let offset = scrollView.contentOffset
        let lowest = max(0, scrollView.contentSize.height - scrollView.bounds.height)
        held = CGPoint(x: offset.x, y: min(offset.y, lowest))
        observation = scrollView.observe(\.contentOffset) { [weak self] scrollView, _ in
            self?.putBack(scrollView)
        }
        putBack(scrollView)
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
