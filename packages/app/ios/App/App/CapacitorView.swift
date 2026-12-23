import SwiftUI
import Capacitor
import PlansaysCapacitorWatch
import WebKit
import os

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
        guard let webView else { fatalError("Capacitor loaded without a web view") }
        let content = webView.configuration.userContentController
        content.add(SwipeBack(on: webView), contentWorld: .page, name: "swipeBack")
        do {
            content.addUserScript(WKUserScript(
                source: try LanguageStore.shared.pageScript(phone: Locale.preferredLanguages),
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        } catch {
            fatalError("The languages of the phone are not text: \(error)")
        }
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "skipWelcome") {
            content.addUserScript(WKUserScript(
                source: "window.plansaysSkipWelcome = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if UserDefaults.standard.bool(forKey: "skipSplash") {
            content.addUserScript(WKUserScript(
                source: "window.plansaysSkipSplash = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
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

// The swipe from the left edge goes back, but only where the page says its Back goes back in the
// history. The app has no Forward, so the swipe from the right edge stays off.
// The content controller keeps its handler, so this must not keep the web view
final class SwipeBack: NSObject, WKScriptMessageHandler {
    private static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "Plan Says Run", category: "SwipeBack")
    private let backs: [UIScreenEdgePanGestureRecognizer]
    private let forwards: [UIScreenEdgePanGestureRecognizer]
    #if DEBUG
    // The UI tests can't complete an edge swipe, so they read the switches here
    private var shown: UIView?
    #endif

    init(on webView: WKWebView) {
        webView.allowsBackForwardNavigationGestures = true
        // Today iOS also adds a swipe from anywhere on the page for each edge, turned off (seen, not
        // documented); it stays off
        let edgePans = webView.gestureRecognizers?
            .compactMap { $0 as? UIScreenEdgePanGestureRecognizer }.filter(\.isEnabled) ?? []
        let backs = edgePans.filter { $0.edges == .left }
        let forwards = edgePans.filter { $0.edges == .right }
        guard backs.count == 1, forwards.count == 1 else {
            let found = "found \(backs.count) left and \(forwards.count) right"
            Self.log.fault("Expected one edge swipe per side, \(found, privacy: .public); the swipe stays off")
            assertionFailure("Expected one edge swipe per side, \(found)")
            // Without the switches the page can't turn, no swipe at all
            webView.allowsBackForwardNavigationGestures = false
            self.backs = []
            self.forwards = []
            super.init()
            return
        }
        self.backs = backs
        self.forwards = forwards
        // Off until the page has said where it is
        for recognizer in backs + forwards { recognizer.isEnabled = false }
        super.init()
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "showSwipeBack") {
            let shown = UIView(frame: CGRect(x: 0, y: 0, width: 1, height: 1))
            shown.isAccessibilityElement = true
            shown.accessibilityIdentifier = "swipeBack"
            webView.addSubview(shown)
            self.shown = shown
            show()
        }
        #endif
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let allowed = message.body as? Bool else {
            Self.log.fault("swipeBack expects a Bool, got \(String(describing: message.body), privacy: .public)")
            assertionFailure("swipeBack expects a Bool, got \(message.body)")
            return
        }
        for recognizer in backs { recognizer.isEnabled = allowed }
        #if DEBUG
        show()
        #endif
    }

    #if DEBUG
    private func show() {
        let state = { (recognizers: [UIGestureRecognizer]) in recognizers.allSatisfy(\.isEnabled) ? "on" : "off" }
        shown?.accessibilityValue = "back \(state(backs)), forward \(state(forwards))"
    }
    #endif
}
