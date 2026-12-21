import SwiftUI
import Capacitor
import WebKit

// SwiftUI's preferredColorScheme would also take the status bar's style away from Capacitor
struct CapacitorView: UIViewControllerRepresentable {
    let interfaceStyle: UIUserInterfaceStyle

    func makeUIViewController(context: Context) -> ThemedBridgeViewController {
        ThemedBridgeViewController()
    }

    func updateUIViewController(_ vc: ThemedBridgeViewController, context: Context) {
        vc.windowStyle = interfaceStyle
    }
}

final class ThemedBridgeViewController: CAPBridgeViewController {
    var windowStyle: UIUserInterfaceStyle = .unspecified {
        didSet { viewIfLoaded?.window?.overrideUserInterfaceStyle = windowStyle }
    }

    private var cover: LaunchCover?

    // Capacitor replaces the content controller of webViewConfiguration(for:), so this is the first place for a handler
    override func capacitorDidLoad() {
        guard let content = webView?.configuration.userContentController
        else { fatalError("Capacitor loaded without a web view") }
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "skipWelcome") {
            content.addUserScript(WKUserScript(
                source: "window.openrunSkipWelcome = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if UserDefaults.standard.bool(forKey: "skipSplash") {
            content.addUserScript(WKUserScript(
                source: "window.openrunSkipSplash = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
            return
        }
        #endif
        let cover = LaunchCover()
        content.addScriptMessageHandler(cover, contentWorld: .page, name: "splash")
        self.cover = cover
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Capacitor turns the bounce off; native lists bounce, also when shorter than the screen
        webView?.scrollView.bounces = true
        webView?.scrollView.alwaysBounceVertical = true
        // Shows until the page draws
        let background = UIColor(named: "LaunchBackground")
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
        cover?.show(over: view)
    }

    // The window is there from now on, before anything is drawn
    override func viewIsAppearing(_ animated: Bool) {
        super.viewIsAppearing(animated)
        cover?.usePhoneStyle()
        view.window?.overrideUserInterfaceStyle = windowStyle
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard let cover else { return }
        cover.fadeToTheme()
        UIView.animate(withDuration: LaunchCover.fade) { self.setNeedsStatusBarAppearanceUpdate() }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        switch cover?.overrideUserInterfaceStyle {
        case .light: .darkContent
        case .dark: .lightContent
        default: super.preferredStatusBarStyle
        }
    }
}

// Looks like the launch screen, until the page has drawn its logo in the same place.
// The content controller keeps its handler, so this must not keep the view controller
final class LaunchCover: UIView, WKScriptMessageHandlerWithReply {
    static let fade = 0.2

    private enum Style { case phone, fading, theme }

    private var isDrawn = false
    private var style = Style.phone
    private var replies: [(Any?, String?) -> Void] = []

    func show(over view: UIView) {
        guard let screen = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view
        else { fatalError("LaunchScreen.storyboard has no view") }
        for (child, parent) in [(screen, self), (self, view)] {
            child.frame = parent.bounds
            child.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            parent.addSubview(child)
        }
        // The page may have a message of its own to show, if its script ran
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self else { return }
            if !isDrawn { NSLog("LaunchCover: the page did not report its logo within 10 s") }
            remove()
        }
    }

    // iOS chose the launch screen by the phone's style, not by the Theme
    func usePhoneStyle() {
        guard let scene = window?.windowScene, style == .phone else { return }
        overrideUserInterfaceStyle = scene.traitCollection.userInterfaceStyle
    }

    func fadeToTheme() {
        guard let window, style == .phone else { return }
        style = .fading
        let changes = window.traitCollection.userInterfaceStyle != overrideUserInterfaceStyle
        UIView.transition(with: self, duration: changes ? Self.fade : 0, options: .transitionCrossDissolve) {
            self.overrideUserInterfaceStyle = .unspecified
            self.updateTraitsIfNeeded()
        } completion: { _ in
            self.style = .theme
            self.removeWhenReady()
        }
    }

    func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        isDrawn = true
        replies.append(replyHandler)
        removeWhenReady()
    }

    private func removeWhenReady() {
        if superview == nil || (isDrawn && style == .theme) { remove() }
    }

    private func remove() {
        removeFromSuperview()
        // The status bar follows it
        overrideUserInterfaceStyle = .unspecified
        replies.forEach { $0(nil, nil) }
        replies = []
    }
}
