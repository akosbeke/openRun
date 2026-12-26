import AuthenticationServices
import Capacitor
import Foundation

@objc(ServerConnectPlugin)
public class ServerConnectPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ServerConnectPlugin"
    public let jsName = "ServerConnect"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteKey", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?
    private var anchor: KeyWindowAnchor?

    // Opens the server's sign-in page in the system sheet and resolves with the URL the server
    // redirects to. Error messages never include the URL: its query holds the sign-in code
    @objc func signIn(_ call: CAPPluginCall) {
        guard let address = call.getString("url").flatMap(URL.init(string:)),
              ["http", "https"].contains(address.scheme?.lowercased()),
              address.host?.isEmpty == false,
              let scheme = call.getString("callbackScheme"), !scheme.isEmpty
        else { return call.reject("url must be an http(s) address and callbackScheme a scheme", "invalidUrl") }
        DispatchQueue.main.async {
            guard self.session == nil else {
                return call.reject("A sign-in is already open", "failed")
            }
            guard let window = keyWindow() else {
                return call.reject("There is no screen to sign in from", "failed")
            }
            let session = ASWebAuthenticationSession(url: address, callback: .customScheme(scheme)) { url, error in
                // Read and written on the main thread only
                DispatchQueue.main.async {
                    self.session = nil
                    self.anchor = nil
                    if let url { return call.resolve(["url": url.absoluteString]) }
                    if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                        return call.reject("The sign-in sheet was closed", "cancelled")
                    }
                    let cause = (error as NSError?).map { " (\($0.domain) \($0.code))" } ?? ""
                    call.reject("The sign-in did not finish" + cause, "failed")
                }
            }
            let anchor = KeyWindowAnchor(window)
            self.anchor = anchor
            session.presentationContextProvider = anchor
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            if !session.start() {
                self.session = nil
                self.anchor = nil
                call.reject("The sign-in sheet could not open", "failed")
            }
        }
    }

    @objc func getKey(_ call: CAPPluginCall) {
        guard let keys = keyStore(call) else { return }
        do {
            call.resolve(try keys.get().map { ["key": $0] } ?? [:])
        } catch {
            rejectKeychain(call, error)
        }
    }

    @objc func setKey(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            return call.reject("key must be a non-empty string", "invalidKey")
        }
        guard let keys = keyStore(call) else { return }
        do {
            try keys.set(key)
            call.resolve()
        } catch {
            rejectKeychain(call, error)
        }
    }

    @objc func deleteKey(_ call: CAPPluginCall) {
        guard let keys = keyStore(call) else { return }
        do {
            try keys.delete()
            call.resolve()
        } catch {
            rejectKeychain(call, error)
        }
    }

    // What the key is for; the runner's server when the call doesn't say. Rejects an unknown one
    private func keyStore(_ call: CAPPluginCall) -> KeyStore? {
        let store = KeyStore.named(call.getString("of") ?? "server")
        if store == nil { call.reject("of must be server or intervals", "invalidStore") }
        return store
    }

    private func rejectKeychain(_ call: CAPPluginCall, _ error: Error) {
        let status = (error as? KeychainError)?.status
        call.reject("The Keychain failed" + (status.map { " (status \($0))" } ?? ""), "failed", error)
    }
}

private func keyWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    return scenes.flatMap(\.windows).first(where: \.isKeyWindow)
}

private final class KeyWindowAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    private let window: UIWindow

    init(_ window: UIWindow) {
        self.window = window
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }
}
