import Capacitor

// Events raised before the plugin loaded. "runsChanged" carries no data, so a run of them is
// kept as one.
struct PendingEvents {
    private var events: [(event: String, data: JSObject)] = []

    mutating func append(_ event: String, _ data: JSObject) {
        if event == "runsChanged", events.last?.event == "runsChanged" { return }
        events.append((event, data))
    }

    mutating func drain() -> [(event: String, data: JSObject)] {
        defer { events = [] }
        return events
    }
}
