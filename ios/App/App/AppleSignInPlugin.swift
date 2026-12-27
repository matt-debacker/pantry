import AuthenticationServices
import Capacitor
import CryptoKit

/// Shows Apple's own sign-in sheet and hands the result to the web app, which signs in to Supabase
/// with it. The app has its own plugin because the community one only supports Capacitor 7.
@objc(AppleSignInPlugin)
public class AppleSignInPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleSignInPlugin"
    public let jsName = "AppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]

    /// The sign-in in progress. Only one sheet can be open at a time.
    private var pending: (call: CAPPluginCall, nonce: String)?

    @objc func authorize(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pending == nil else {
                call.reject("Sign in with Apple is already open.")
                return
            }
            // Apple puts the hash in its token, and Supabase checks it against the nonce itself, so
            // a stolen token can't be used without the nonce.
            let nonce = UUID().uuidString + UUID().uuidString
            let hash = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            self.pending = (call, nonce)

            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = hash
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }
}

extension AppleSignInPlugin: ASAuthorizationControllerDelegate {
    public func authorizationController(
        controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        guard let (call, nonce) = pending else { return }
        pending = nil
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let identityToken = String(data: tokenData, encoding: .utf8)
        else {
            call.reject("Apple didn't return a sign-in. Try again.")
            return
        }
        var result: [String: Any] = ["identityToken": identityToken, "nonce": nonce]
        // Lets the server end the app's access when the person deletes their account.
        if let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }) {
            result["authorizationCode"] = code
        }
        // Apple only gives the name the first time someone uses the app.
        if let name = credential.fullName {
            let fullName = PersonNameComponentsFormatter().string(from: name)
            if !fullName.isEmpty { result["fullName"] = fullName }
        }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let (call, _) = pending else { return }
        pending = nil
        if (error as? ASAuthorizationError)?.code == .canceled {
            call.resolve(["cancelled": true])
        } else {
            CAPLog.print("Sign in with Apple failed:", error)
            call.reject("Sign in with Apple didn't work. Try again.", nil, error)
        }
    }
}

extension AppleSignInPlugin: ASAuthorizationControllerPresentationContextProviding {
    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
