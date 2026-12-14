import HealthKit
import SwiftUI

// Test-only app: writes known runs into the simulator's Health for the UI tests.
// Launch with `-scenario <name>` or `-clear`; the label shows "Seeded: ..." or "Failed: ...".
@main
struct HealthSeederApp: App {
    @State private var status = "Working"

    var body: some Scene {
        WindowGroup {
            Text(status)
                .padding()
                .task { status = await runLaunchArguments() }
        }
    }
}

private enum SeederError: Error, CustomStringConvertible {
    case badArguments, healthUnavailable

    var description: String {
        switch self {
        case .badArguments: "launch with -scenario <name> or -clear"
        case .healthUnavailable: "Health data is unavailable"
        }
    }
}

private func runLaunchArguments() async -> String {
    do {
        guard HKHealthStore.isHealthDataAvailable() else { throw SeederError.healthUnavailable }
        let store = HKHealthStore()
        let types = Set(seederTypes)
        try await store.requestAuthorization(toShare: types, read: types)

        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-clear") {
            try await clear(store: store)
            return "Seeded: clear"
        }
        guard let index = arguments.firstIndex(of: "-scenario"), index + 1 < arguments.count,
            let scenario = Scenario(rawValue: arguments[index + 1])
        else { throw SeederError.badArguments }
        try await seed(scenario, store: store, now: Date())
        return "Seeded: \(scenario.rawValue)"
    } catch {
        return "Failed: \(error)"
    }
}
