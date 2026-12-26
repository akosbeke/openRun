import Combine
import UIKit

public enum AppTheme: String {
    case system, light, dark
}

public final class ThemeStore: ObservableObject {
    public static let shared = ThemeStore(defaults: .standard)

    private static let key = "plansays.theme"
    private let defaults: UserDefaults

    @Published public private(set) var theme: AppTheme

    init(defaults: UserDefaults) {
        self.defaults = defaults
        defaults.takeOver("openrun.theme", as: Self.key)
        theme = defaults.string(forKey: Self.key).flatMap(AppTheme.init(rawValue:)) ?? .system
    }

    public var interfaceStyle: UIUserInterfaceStyle {
        switch theme {
        case .system: .unspecified
        case .light: .light
        case .dark: .dark
        }
    }

    func set(_ theme: AppTheme) {
        defaults.set(theme.rawValue, forKey: Self.key)
        self.theme = theme
    }
}
