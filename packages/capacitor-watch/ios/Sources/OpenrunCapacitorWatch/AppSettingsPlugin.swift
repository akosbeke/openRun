import Capacitor
import Foundation

@objc(AppSettingsPlugin)
public class AppSettingsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppSettingsPlugin"
    public let jsName = "AppSettings"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "region", returnType: CAPPluginReturnPromise)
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
}
