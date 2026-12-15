import SwiftUI

public enum AppTheme: String {
    case system, light, dark
}

public final class ThemeStore: ObservableObject {
    public static let shared = ThemeStore(defaults: .standard)

    private static let key = "openrun.theme"
    private let defaults: UserDefaults

    @Published public private(set) var theme: AppTheme

    init(defaults: UserDefaults) {
        self.defaults = defaults
        theme = defaults.string(forKey: Self.key).flatMap(AppTheme.init(rawValue:)) ?? .system
    }

    // nil follows the system setting
    public var colorScheme: ColorScheme? {
        switch theme {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }

    func set(_ theme: AppTheme) {
        defaults.set(theme.rawValue, forKey: Self.key)
        self.theme = theme
    }
}
