import Foundation

extension UserDefaults {
    // The app was called openRun up to version 1.0.1, and its keys with it. A value under the new key is
    // the later one
    func takeOver(_ oldKey: String, as key: String) {
        guard let value = object(forKey: oldKey) else { return }
        if object(forKey: key) == nil { set(value, forKey: key) }
        removeObject(forKey: oldKey)
    }
}
