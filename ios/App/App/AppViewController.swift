import Capacitor

/// The web view, plus the plugins that live in this project instead of an npm package.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppleSignInPlugin())
        bridge?.registerPluginInstance(PageHoldPlugin())
    }
}
