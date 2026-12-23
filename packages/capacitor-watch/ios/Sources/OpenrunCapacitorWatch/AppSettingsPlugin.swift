import Capacitor
import Foundation
import UIKit

enum StatusBarStyle: String {
    case `default`, light, dark

    var uiStyle: UIStatusBarStyle {
        switch self {
        case .default: .default
        case .light: .lightContent
        case .dark: .darkContent
        }
    }
}

@objc(AppSettingsPlugin)
public class AppSettingsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppSettingsPlugin"
    public let jsName = "AppSettings"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLanguage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setStatusBar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "region", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFile", returnType: CAPPluginReturnPromise)
    ]

    @objc func setTheme(_ call: CAPPluginCall) {
        guard let theme = call.getString("theme").flatMap(AppTheme.init(rawValue:)) else {
            return call.reject("theme must be system, light or dark", "invalidTheme")
        }
        DispatchQueue.main.async {
            ThemeStore.shared.set(theme)
            call.resolve()
        }
    }

    @objc func setLanguage(_ call: CAPPluginCall) {
        do {
            try LanguageStore.shared.set(NativeLanguage(call.jsObjectRepresentation))
            call.resolve()
        } catch {
            call.reject("language and missedRuns must be the words of a language", "invalidLanguage", error)
        }
    }

    @objc func setStatusBar(_ call: CAPPluginCall) {
        guard let style = call.getString("style").flatMap(StatusBarStyle.init(rawValue:)) else {
            return call.reject("style must be default, light or dark", "invalidStyle")
        }
        DispatchQueue.main.async {
            guard let bridge = self.bridge else {
                return call.reject("There is no screen whose status bar can change", "failed")
            }
            bridge.statusBarStyle = style.uiStyle
            // In the dark theme iOS darkens the page behind the bar, which would hide dark text
            if #available(iOS 26.0, *) {
                bridge.webView?.scrollView.topEdgeEffect.isHidden = style == .dark
            }
            call.resolve()
        }
    }

    @objc func tap(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            call.resolve()
        }
    }

    @objc func region(_ call: CAPPluginCall) {
        guard let region = Locale.current.region?.identifier else { return call.resolve([:]) }
        call.resolve(["region": region])
    }

    // Resolves once the share sheet has closed; completed is whether the runner shared or saved
    @objc func shareFile(_ call: CAPPluginCall) {
        guard let path = call.getString("path"),
              let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
              let file = sharedFile(path, in: caches)
        else { return call.reject("path must be a file in the app's caches", "invalidFile") }
        DispatchQueue.main.async {
            guard let viewController = self.bridge?.viewController else {
                return call.reject("There is no screen to share from", "failed")
            }
            guard viewController.presentedViewController == nil else {
                return call.reject("The screen is already showing something else", "failed")
            }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.excludedActivityTypes = exportExcludedActivities
            sheet.popoverPresentationController?.sourceView = viewController.view
            sheet.popoverPresentationController?.sourceRect = CGRect(
                x: viewController.view.bounds.midX, y: viewController.view.bounds.midY,
                width: 0, height: 0)
            sheet.popoverPresentationController?.permittedArrowDirections = []
            let outcome = ShareOutcome()
            sheet.completionWithItemsHandler = { [weak sheet] _, completed, _, error in
                let sheetGone = { [weak sheet] in
                    sheet.map { $0.presentingViewController == nil || $0.isBeingDismissed } ?? true
                }
                outcome.settle(error: error, completed: completed, sheetGone: sheetGone) { result in
                    switch result {
                    case .resolved(let completed): call.resolve(ShareOutcome.payload(completed: completed))
                    case .failed(let error): call.reject(error.localizedDescription, "failed", error)
                    }
                }
            }
            viewController.present(sheet, animated: true)
        }
    }
}
