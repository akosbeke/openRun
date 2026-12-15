import Capacitor

@objc(AppSettingsPlugin)
public class AppSettingsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppSettingsPlugin"
    public let jsName = "AppSettings"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise)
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
}
