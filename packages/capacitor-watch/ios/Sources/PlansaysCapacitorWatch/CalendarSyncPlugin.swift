import Capacitor
import CryptoKit
import EventKit

// Messages hold no words or times of an event
enum CalendarSyncError: Error, Equatable {
    case notAuthorized, calendarGone, noAccount, invalidEvent
    case failed(step: String, domain: String, code: Int)

    var code: String {
        switch self {
        case .notAuthorized: "notAuthorized"
        case .calendarGone: "calendarGone"
        case .noAccount: "noAccount"
        case .invalidEvent: "invalidEvent"
        case .failed: "failed"
        }
    }

    var message: String {
        switch self {
        case .notAuthorized: "Plan Says Run has no full access to the calendars"
        case .calendarGone: "the calendar of Plan Says Run was deleted"
        case .noAccount: "no account takes a new calendar"
        case .invalidEvent: "events must be a list of calendar events"
        case .failed(let step, let domain, let code): "\(step) failed (\(domain) \(code))"
        }
    }

    // The account or the calendar doesn't allow it, so trying again won't help
    var isRefusal: Bool {
        guard case .failed(_, EKErrorDomain, let code) = self else { return false }
        let refusals: [EKError.Code] = [
            .sourceDoesNotAllowCalendarAddDelete, .sourceDoesNotAllowEvents, .calendarIsImmutable, .calendarReadOnly,
        ]
        return refusals.contains { $0.rawValue == code }
    }
}

// What the plugin remembers of its calendar
struct CalendarRecord: Codable {
    var calendarId: String?
    var title: String? // as last seen: the runner can rename it
    // Other calendars of ours that hold no marker any more, to be deleted with this one
    var emptied: [String] = []
    var entries: [String: WrittenEvent] = [:]
}

struct CalendarRecordStore {
    private static let key = "openrun.calendar.record"
    let defaults: UserDefaults

    // One that can't be read counts as none: the calendar is then found by its events, as after a reinstall
    func read() -> CalendarRecord {
        guard let data = defaults.data(forKey: Self.key),
              let record = try? JSONDecoder().decode(CalendarRecord.self, from: data) else { return CalendarRecord() }
        return record
    }

    func write(_ record: CalendarRecord) throws {
        defaults.set(try JSONEncoder().encode(record), forKey: Self.key)
    }

    func clear() {
        defaults.removeObject(forKey: Self.key)
    }
}

private let year: TimeInterval = 366 * 24 * 60 * 60
// Far beyond any plan: a calendar goes only when it holds nothing of the runner's
private let farReach = 50 * year

// A calendar the app's events are removed from
private struct Cleaning {
    let calendar: StoredCalendar
    let own: Set<String> // item ids
    let holdsOthers: Bool
    let holdsOtherPlans: Bool

    init(_ calendar: StoredCalendar, _ existing: [ExistingEvent], own: Set<String>, holdsOtherPlans: Bool = false) {
        self.calendar = calendar
        self.own = own
        self.holdsOtherPlans = holdsOtherPlans
        holdsOthers = !Set(existing.map(\.itemId)).isSubset(of: own)
    }
}

// Keeps the app's calendar in step with the wanted events. Work runs in the order it was asked for,
// off the main thread.
final class CalendarSync {
    static let shared = CalendarSync(store: EventKitStore(), defaults: .standard)
    static let title = "Plan Says Run"

    private let store: CalendarStore
    private let records: CalendarRecordStore
    private let now: () -> Date
    private let timeZone: () -> TimeZone
    private let queue = DispatchQueue(label: "run.plansays.calendar")

    init(
        store: CalendarStore, defaults: UserDefaults, now: @escaping () -> Date = Date.init,
        // The zone EventKit gives all-day events in
        timeZone: @escaping () -> TimeZone = { NSTimeZone.default }
    ) {
        self.store = store
        records = CalendarRecordStore(defaults: defaults)
        self.now = now
        self.timeZone = timeZone
    }

    func authorization() -> EKAuthorizationStatus {
        store.authorization()
    }

    func requestAccess() async -> Result<EKAuthorizationStatus, CalendarSyncError> {
        do {
            try await store.requestAccess()
        } catch {
            return .failure(failure("asking for access", error))
        }
        return .success(store.authorization())
    }

    func replaceAll(_ events: [WantedEvent], done: @escaping (Result<Void, CalendarSyncError>) -> Void) {
        run({ try self.replace(with: events) }, done: done)
    }

    func remove(done: @escaping (Result<Void, CalendarSyncError>) -> Void) {
        run({ try self.removeOwn() }, done: done)
    }

    private func run(_ work: @escaping () throws -> Void, done: @escaping (Result<Void, CalendarSyncError>) -> Void) {
        queue.async {
            done(Result {
                try work()
            }.mapError { error in
                if error is CalendarChangesError { return .invalidEvent }
                return error as? CalendarSyncError ?? self.failure("keeping the calendar", error)
            })
        }
    }

    private func begin() throws {
        guard store.authorization() == .fullAccess else { throw CalendarSyncError.notAuthorized }
        // Also shows a store made before access was given its calendars
        store.reset()
    }

    private func replace(with wanted: [WantedEvent]) throws {
        try begin()
        let zone = timeZone()
        let record = records.read()
        let times = Dictionary(
            uniqueKeysWithValues: try wanted.map { ($0.id, try eventTimes($0.when, in: zone)) })
        let range = searchRange(Array(times.values), record, reach: year)

        var others = try otherCalendars(record, wanted: wanted, times: Array(times.values)).filter { !$0.own.isEmpty }
        let calendar: StoredCalendar
        if let recorded = recordedCalendar(record) {
            calendar = recorded
        } else if let ours = others.firstIndex(where: { !$0.holdsOtherPlans }) {
            calendar = others.remove(at: ours).calendar
        } else if record.calendarId != nil {
            try commit {
                for other in others { try removeEvents(other.own) }
                return !others.isEmpty
            }
            records.clear()
            throw CalendarSyncError.calendarGone
        } else {
            calendar = try makeCalendar()
        }

        let found = try search(calendar, range)
        let existing = found + (try recordedEvents(record, in: calendar, missingFrom: found))
        let changes = try calendarChanges(
            wanted: wanted, existing: existing, record: record.entries, timeZone: zone)
        let single = singleEvents(existing)
        let update = changes.update.filter { itemId, event in
            guard let written = record.entries[event.id], let found = single[itemId] else { return true }
            return written.wanted != digest(event, times[event.id]!) || !written.accepted.contains(digest(found))
        }

        var readBack: [String: () -> ExistingEvent] = [:]
        try commit {
            // The calendars stay, also empty: their account may still be downloading events of the runner
            for other in others { try removeEvents(other.own) }
            try removeEvents(changes.remove)
            for (itemId, event) in update.map({ (Optional($0.itemId), $0.event) }) + changes.add.map({ (nil, $0) }) {
                readBack[event.id] = try step("saving an event") {
                    try store.save(event, at: times[event.id]!, in: zone, calendar: calendar.id, itemId: itemId)
                }
            }
            return !others.isEmpty || !changes.remove.isEmpty || !readBack.isEmpty
        }

        // Only the wanted entries: what an entry that is gone left behind could claim an equal event
        // of the runner
        var entries: [String: WrittenEvent] = [:]
        for event in wanted {
            let before = changes.matched[event.id].flatMap { single[$0] }
            if let saved = readBack[event.id]?() {
                let wantedDigest = digest(event, times[event.id]!)
                var accepted = [digest(saved)]
                // Written before and different again: the account may have changed it after the sync
                if let before, record.entries[event.id]?.wanted == wantedDigest,
                   isRewrite(before, of: event, at: times[event.id]!, in: zone) {
                    accepted.append(digest(before))
                }
                entries[event.id] = WrittenEvent(
                    itemId: saved.itemId, title: saved.title, times: saved.times, timeZone: zone.identifier,
                    wanted: wantedDigest, accepted: accepted)
            } else if let itemId = changes.matched[event.id], var known = record.entries[event.id] {
                known.itemId = itemId
                entries[event.id] = known
            } else if let before {
                entries[event.id] = WrittenEvent(
                    itemId: before.itemId, title: before.title, times: before.times, timeZone: zone.identifier)
            }
        }
        let emptied = Set(record.emptied + others.filter { !$0.holdsOtherPlans }.map(\.calendar.id))
            .subtracting([calendar.id]).sorted()
        try records.write(CalendarRecord(
            calendarId: calendar.id, title: calendar.title, emptied: emptied, entries: entries))
    }

    private func removeOwn() throws {
        let record = records.read()
        guard record.calendarId != nil else { return } // It never made one here
        try begin()
        var cleanings = try otherCalendars(record)
        if let calendar = recordedCalendar(record) {
            let found = try search(calendar, searchRange([], record, reach: farReach))
            let missed = try recordedEvents(record, in: calendar, missingFrom: found)
            // The calendar looks empty but isn't: what else is in it is not known either
            if found.isEmpty && !missed.isEmpty {
                throw failure("searching the calendar", CalendarStoreError.missedEvents)
            }
            let existing = found + missed
            let own = try calendarChanges(
                wanted: [], existing: existing, record: record.entries, timeZone: timeZone()).remove
            cleanings.append(Cleaning(calendar, existing, own: Set(own)))
        }
        do {
            try commit {
                for cleaning in cleanings {
                    if cleaning.holdsOthers {
                        try removeEvents(cleaning.own)
                    } else {
                        try step("removing the calendar") { try store.removeCalendar(cleaning.calendar.id) }
                    }
                }
                return !cleanings.isEmpty
            }
        } catch let error as CalendarSyncError where error.isRefusal {
            // A calendar that can't be removed stays, without our events
            try commit {
                for cleaning in cleanings { try removeEvents(cleaning.own) }
                return true
            }
        }
        records.clear()
    }

    private func recordedCalendar(_ record: CalendarRecord) -> StoredCalendar? {
        store.calendars().first { $0.id == record.calendarId }
    }

    // A full sync, a reinstall or another device can leave a calendar of ours that is not the recorded
    // one. A partner's shared one has the same title and markers of the app too, but of other plans.
    private func otherCalendars(
        _ record: CalendarRecord, wanted: [WantedEvent] = [], times: [EventTimes] = []
    ) throws -> [Cleaning] {
        let plans = Set((wanted.map(\.id) + record.entries.keys).compactMap(planId))
        let recorded = Set(record.entries.values.map(\.itemId))
        let range = searchRange(times, record, reach: farReach)
        return try store.calendars()
            .filter { $0.id != record.calendarId && $0.isWritable && [Self.title, record.title].contains($0.title) }
            .sorted { $0.id < $1.id }
            .compactMap { calendar in
                let existing = try search(calendar, range)
                let withMarker = existing.filter { entryId($0.url) != nil }
                let marked = withMarker.filter { entryId($0.url).flatMap(planId).map(plans.contains) ?? false }
                guard !marked.isEmpty || record.emptied.contains(calendar.id) else { return nil }
                let own = Set(marked.map(\.itemId)).union(existing.map(\.itemId).filter(recorded.contains))
                return Cleaning(calendar, existing, own: own, holdsOtherPlans: marked.count < withMarker.count)
            }
    }

    private func search(_ calendar: StoredCalendar, _ range: DateInterval) throws -> [ExistingEvent] {
        try step("searching the calendar") { try store.events(in: calendar.id, range) }
    }

    // Those the search didn't return, such as one the runner moved years away
    private func recordedEvents(
        _ record: CalendarRecord, in calendar: StoredCalendar, missingFrom found: [ExistingEvent]
    ) throws -> [ExistingEvent] {
        try step("searching the calendar") {
            try Set(record.entries.values.map(\.itemId)).subtracting(found.map(\.itemId)).compactMap {
                guard let item = try store.event($0), item.calendar == calendar.id else { return nil }
                return item.event
            }
        }
    }

    private func removeEvents(_ itemIds: some Sequence<String>) throws {
        for itemId in itemIds {
            try step("removing an event") { try store.removeEvent(itemId) }
        }
    }

    // Recorded at once: an empty calendar can't be told from one of the runner's
    private func makeCalendar() throws -> StoredCalendar {
        for account in store.accounts() {
            do {
                let id = try step("making the calendar") { try store.makeCalendar(titled: Self.title, in: account) }
                try records.write(CalendarRecord(calendarId: id, title: Self.title))
                return StoredCalendar(id: id, title: Self.title, isWritable: true)
            } catch let error as CalendarSyncError {
                store.reset()
                guard error.isRefusal else { throw error }
            }
        }
        throw CalendarSyncError.noAccount
    }

    private func searchRange(_ times: [EventTimes], _ record: CalendarRecord, reach: TimeInterval) -> DateInterval {
        let all = times + record.entries.values.map(\.times)
        let today = now()
        let start = all.map(\.start).reduce(today, min)
        let end = all.map(\.end).reduce(today, max)
        return DateInterval(start: start.addingTimeInterval(-reach), end: end.addingTimeInterval(reach))
    }

    // All of the changes or none; they return whether there were any
    private func commit(_ changes: () throws -> Bool) throws {
        do {
            if try changes() { try step("saving the calendar") { try store.commit() } }
        } catch {
            store.reset()
            throw error
        }
    }

    private func step<T>(_ name: String, _ body: () throws -> T) throws -> T {
        do {
            return try body()
        } catch {
            throw failure(name, error)
        }
    }

    private func failure(_ step: String, _ error: Error) -> CalendarSyncError {
        let error = error as NSError
        return .failed(step: step, domain: error.domain, code: error.code)
    }
}

// Of `${plan id}/${session}`
private func planId(_ entryId: String) -> String? {
    entryId.lastIndex(of: "/").map { String(entryId[..<$0]) }
}

// By item id, without those the runner made repeat
private func singleEvents(_ events: [ExistingEvent]) -> [String: ExistingEvent] {
    Dictionary(grouping: events, by: \.itemId).compactMapValues { occurrences in
        Set(occurrences.map(\.times.start)).count == 1 ? occurrences.first : nil
    }
}

// What an account can make of an event it stores: other notes, rounded times
private func isRewrite(_ event: ExistingEvent, of wanted: WantedEvent, at times: EventTimes, in zone: TimeZone) -> Bool {
    let isClose = { (a: Date, b: Date) in abs(a.timeIntervalSince(b)) < 60 }
    let sameTime = times.allDay
        ? sameTimes(event.times, in: zone, times, in: zone)
        : !event.times.allDay && isClose(event.times.start, times.start) && isClose(event.times.end, times.end)
    return event.title == wanted.title && sameTime && (event.isFree ?? times.allDay) == times.allDay
}

// The record holds no notes, so it tells them apart by a hash
private func digest(_ title: String, _ notes: String?, _ times: EventTimes, _ isFree: Bool?) -> String {
    let parts = [
        title, notes ?? "", "\(times.start.timeIntervalSince1970)", "\(times.end.timeIntervalSince1970)",
        "\(times.allDay)", isFree.map { "\($0)" } ?? "",
    ]
    let hash = SHA256.hash(data: Data(parts.map { "\($0.utf8.count):\($0)" }.joined().utf8))
    return Data(hash).base64EncodedString()
}

private func digest(_ event: ExistingEvent) -> String {
    digest(event.title, event.notes, event.times, event.isFree)
}

private func digest(_ event: WantedEvent, _ times: EventTimes) -> String {
    digest(event.title, event.notes, times, nil)
}

// Write-only access can't correct or remove an entry, so it counts as refused
func calendarAuthorization(_ status: EKAuthorizationStatus) -> String {
    switch status {
    case .notDetermined: "notDetermined"
    case .restricted: "restricted"
    case .fullAccess: "authorized"
    default: "denied"
    }
}

@objc(CalendarSyncPlugin)
public class CalendarSyncPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CalendarSyncPlugin"
    public let jsName = "CalendarSync"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "replaceAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]
    var sync = CalendarSync.shared

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["authorization": calendarAuthorization(sync.authorization())])
    }

    @objc func requestAuthorization(_ call: CAPPluginCall) {
        Task {
            switch await sync.requestAccess() {
            case .success(let status): call.resolve(["authorization": calendarAuthorization(status)])
            case .failure(let error): call.reject(error.message, error.code)
            }
        }
    }

    @objc func replaceAll(_ call: CAPPluginCall) {
        // JSONSerialization raises an exception Swift can't catch
        guard let raw = call.getArray("events"), JSONSerialization.isValidJSONObject(raw),
              let data = try? JSONSerialization.data(withJSONObject: raw),
              let events = try? decodeWantedEvents(data) else {
            return settle(call, .failure(.invalidEvent))
        }
        sync.replaceAll(events) { self.settle(call, $0) }
    }

    @objc func remove(_ call: CAPPluginCall) {
        sync.remove { self.settle(call, $0) }
    }

    private func settle(_ call: CAPPluginCall, _ result: Result<Void, CalendarSyncError>) {
        switch result {
        case .success: call.resolve()
        case .failure(let error): call.reject(error.message, error.code)
        }
    }
}
