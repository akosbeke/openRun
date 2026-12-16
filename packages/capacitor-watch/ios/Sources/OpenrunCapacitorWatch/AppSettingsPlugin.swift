import Capacitor
import Foundation
import UIKit

@objc(AppSettingsPlugin)
public class AppSettingsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppSettingsPlugin"
    public let jsName = "AppSettings"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise),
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

    @objc func region(_ call: CAPPluginCall) {
        guard let region = Locale.current.region?.identifier else { return call.resolve([:]) }
        call.resolve(["region": region])
    }

    // Resolves once the share sheet has closed, whether or not the runner saved
    @objc func shareFile(_ call: CAPPluginCall) {
        guard let path = call.getString("path"),
              let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
              let file = sharedFile(path, in: caches)
        else { return call.reject("path must be a file in the app's caches", "invalidFile") }
        DispatchQueue.main.async {
            guard let viewController = self.bridge?.viewController else {
                return call.reject("There is no screen to share from", "failed")
            }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = viewController.view
            sheet.popoverPresentationController?.sourceRect = CGRect(
                x: viewController.view.bounds.midX, y: viewController.view.bounds.midY,
                width: 0, height: 0)
            sheet.popoverPresentationController?.permittedArrowDirections = []
            sheet.completionWithItemsHandler = { _, _, _, error in
                if let error {
                    call.reject(error.localizedDescription, "failed", error)
                } else {
                    call.resolve()
                }
            }
            viewController.present(sheet, animated: true)
        }
    }
}
