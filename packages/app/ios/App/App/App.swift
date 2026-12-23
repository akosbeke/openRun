import SwiftUI
import Capacitor
import PlansaysCapacitorWatch

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    @ObservedObject private var theme = ThemeStore.shared

    var body: some Scene {
        WindowGroup {
            CapacitorView(interfaceStyle: theme.interfaceStyle)
                .ignoresSafeArea()
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
