import Foundation

// What iOS says without the app, as the app handed it over
struct NativeLanguage: Codable, Equatable {
    struct MissedRuns: Codable, Equatable {
        let title: String
        // Holds {time} and {day}
        let body: String
        // DateFormatter patterns
        let dayFormat: String
        let timeFormat: String
    }

    let language: String
    // Absent when the phone decides
    let chosen: String?
    let missedRuns: MissedRuns

    // Until the app has run once. The texts are those of packages/text
    static let english = NativeLanguage(
        language: "en", chosen: nil,
        missedRuns: MissedRuns(
            title: "Check your run log",
            body: "Plan Says Run may have missed runs before {time} on {day}. Check your log.",
            dayFormat: "EEEE d MMMM", timeFormat: "HH:mm"))
}

enum NativeLanguageError: Error {
    case notJSON
}

extension NativeLanguage {
    init(_ options: [String: Any]) throws {
        // JSONSerialization raises an exception Swift can't catch
        guard JSONSerialization.isValidJSONObject(options) else { throw NativeLanguageError.notJSON }
        self = try JSONDecoder().decode(Self.self, from: JSONSerialization.data(withJSONObject: options))
    }
}

public final class LanguageStore {
    public static let shared = LanguageStore(defaults: .standard)

    private static let key = "plansays.language"
    private let defaults: UserDefaults

    init(defaults: UserDefaults) {
        self.defaults = defaults
        defaults.takeOver("openrun.language", as: Self.key)
    }

    var words: NativeLanguage {
        guard let data = defaults.data(forKey: Self.key) else { return .english }
        do {
            return try JSONDecoder().decode(NativeLanguage.self, from: data)
        } catch {
            NSLog("LanguageStore: the stored words were not read: \(error)")
            return .english
        }
    }

    func set(_ words: NativeLanguage) throws {
        defaults.set(try JSONEncoder().encode(words), forKey: Self.key)
    }

    // Runs before the page: the web view tells it only the first language of the phone, and the
    // chosen one is in a file the page reads too late for its loading screen
    public func pageScript(phone languages: [String]) throws -> String {
        struct Phone: Encodable {
            let languages: [String]
            let chosen: String?
        }
        let phone = try JSONEncoder().encode(Phone(languages: languages, chosen: words.chosen))
        return "window.plansaysPhone = \(String(decoding: phone, as: UTF8.self))"
    }
}
