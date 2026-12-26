import Capacitor
import CryptoKit
import EventKit

// Messages go to the log, so they hold no words or times of an event
enum CalendarSyncError: Error, Equatable {
    case notAuthorized
    case restricted // Screen Time or a managed iPhone blocks the calendars
    case calendarGone, noAccount
    case invalidEvent(rule: String, index: Int?)
    case failed(step: String, domain: String, code: Int)

    var code: String {
        switch self {
        case .notAuthorized: "notAuthorized"
        case .restricted: "restricted"
        case .calendarGone: "calendarGone"
        case .noAccount: "noAccount"
        case .invalidEvent: "invalidEvent"
        case .failed: "failed"
        }
    }

    var message: String {
        switch self {
        case .notAuthorized: "Plan Says Run has no full access to the calendars"
        case .restricted: "this iPhone blocks the calendars"
        case .calendarGone: "the calendar of Plan Says Run can't be found"
        case .noAccount: "no account takes a new calendar"
        case .invalidEvent(let rule, let index): "invalid event\(index.map { " \($0)" } ?? "s"): \(rule)"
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
    // Other calendars that were ours, held nothing else and are empty now, to be deleted with this one
    var emptied: [String]?
    // Until every other calendar is clean: the plans of earlier entries, to know ours by
    var plans: [String]?
    var entries: [String: WrittenEvent] = [:]

    var knownPlans: Set<String> { Set(entries.keys.compactMap(planId) + (plans ?? [])) }
}

struct CalendarRecordStore {
    private static let key = "plansays.calendar.record"
    // Kept beside the record too, so one that can't be read doesn't lose the calendar
    private static let calendarKey = "plansays.calendar.id"
    let defaults: UserDefaults

    init(defaults: UserDefaults) {
        self.defaults = defaults
        defaults.takeOver("openrun.calendar.record", as: Self.key)
        defaults.takeOver("openrun.calendar.id", as: Self.calendarKey)
    }

    var calendarId: String? { defaults.string(forKey: Self.calendarKey) }

    // An empty one when the app never made a calendar here
    func read() throws -> CalendarRecord {
        guard let data = defaults.data(forKey: Self.key) else { return CalendarRecord() }
        return try JSONDecoder().decode(CalendarRecord.self, from: data)
    }

    func write(_ record: CalendarRecord) throws {
        defaults.set(try JSONEncoder().encode(record), forKey: Self.key)
        defaults.set(record.calendarId, forKey: Self.calendarKey)
    }

    func clear() {
        defaults.removeObject(forKey: Self.key)
        defaults.removeObject(forKey: Self.calendarKey)
    }
}

private let year: TimeInterval = 366 * 24 * 60 * 60
// Far beyond any plan, as a calendar goes only when it holds nothing of the runner's. No search goes
// further from today
private let farReach = 50 * year
// iOS can be set to download only events of the last two weeks or more. An older one that isn't seen can
// still be in the account
private let alwaysThere: TimeInterval = 14 * 24 * 60 * 60

// A calendar the app's events are removed from
private struct Cleaning {
    let calendar: StoredCalendar
    let own: Set<String> // item ids
    let holdsOtherPlans: Bool
    // A calendar is ours when it is the recorded one, or when it holds at least half of the entries we
    // last wrote or of those we want now, and no markers of another plan. Only entries from 14 days ago
    // onwards count (alwaysThere), or all when there are none. Fewer than four prove nothing: a copied
    // session can be all that is downloaded yet of a partner's calendar. Only one of ours is taken over
    // or deleted. One we emptied earlier goes only while it is still empty
    let isOurs: Bool
    let canGo: Bool // the calendar itself, with our events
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
    private let logLine: (String) -> Void
    private let queue = DispatchQueue(label: "run.plansays.calendar")

    init(
        store: CalendarStore, defaults: UserDefaults, now: @escaping () -> Date = Date.init,
        // The zone EventKit gives all-day events in
        timeZone: @escaping () -> TimeZone = { NSTimeZone.default },
        logLine: @escaping (String) -> Void = { NSLog("%@", "CalendarSync: \($0)") }
    ) {
        self.store = store
        records = CalendarRecordStore(defaults: defaults)
        self.now = now
        self.timeZone = timeZone
        self.logLine = logLine
    }

    func authorization() -> EKAuthorizationStatus {
        store.authorization()
    }

    func requestAccess() async -> Result<EKAuthorizationStatus, CalendarSyncError> {
        do {
            try await store.requestAccess()
        } catch {
            return .failure(log(error, as: "asking for access"))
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
            done(Result { try work() }.mapError { self.log($0) })
        }
    }

    private func begin() throws {
        switch store.authorization() {
        case .fullAccess: break
        case .restricted: throw CalendarSyncError.restricted
        default: throw CalendarSyncError.notAuthorized
        }
        // Also shows a store made before access was given its calendars
        store.reset()
    }

    private func replace(with wanted: [WantedEvent]) throws {
        try begin()
        let zone = timeZone()
        let (record, isDamaged) = try readRecord(orNone: !wanted.isEmpty)
        // Nothing to make a calendar for. Two phones on one account would empty each other's
        guard record.calendarId != nil || !wanted.isEmpty else { return }
        let times = Dictionary(
            uniqueKeysWithValues: try wanted.map { ($0.id, try eventTimes($0.when, in: zone)) })
        let range = searchRange(Array(times.values), record, reach: year)

        var known = record
        known.plans = record.knownPlans.union(wanted.map(\.id).compactMap(planId)).sorted()

        let (calendar, isAdopted, left) = try calendarToUpdate(known, wanted: times, isDamaged: isDamaged)
        let found = try search(calendar, range)
        let existing = found + (try recordedEvents(record, in: calendar, missingFrom: found))
        let changes = try calendarChanges(
            wanted: wanted, existing: existing, record: record.entries, timeZone: zone)
        if isDamaged && calendar.id == record.calendarId {
            try expectKnown(changes.remove + changes.matched.values, in: existing)
        }
        let single = singleEvents(existing)
        let update = changes.update.filter { itemId, event in
            guard let written = record.entries[event.id], let found = single[itemId] else { return true }
            return hasOldMarker(found.url) || written.wanted != digest(event, times[event.id]!) || !written.accepted.contains(digest(found))
        }

        // Old entries that can still be in the account, where writing them again would show them twice:
        // those recorded, and all in a calendar just adopted, as nothing tells which were written there
        let hasEnded = { [since = now().addingTimeInterval(-alwaysThere)] (times: EventTimes) in times.end < since }
        let unseen = Set(changes.add.map(\.id).filter { id in
            let written = record.entries[id]
            return (written != nil || isAdopted) && (hasEnded(times[id]!) || written.map { hasEnded($0.times) } ?? false)
        })
        let add = changes.add.filter { !unseen.contains($0.id) }

        var readBack: [String: () -> ExistingEvent] = [:]
        if !changes.remove.isEmpty || !update.isEmpty || !add.isEmpty {
            try commit {
                try removeEvents(changes.remove)
                for (itemId, event) in update.map({ (Optional($0.itemId), $0.event) }) + add.map({ (nil, $0) }) {
                    readBack[event.id] = try step("saving an event") {
                        try store.save(event, at: times[event.id]!, in: zone, calendar: calendar.id, itemId: itemId)
                    }
                }
            }
        }

        // Only the wanted entries: what an entry that is gone left behind could claim an equal event
        // of the runner
        var entries: [String: WrittenEvent] = [:]
        for event in wanted {
            let itemId = changes.matched[event.id]
            let before = itemId.flatMap { single[$0] }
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
            } else if let itemId, var written = record.entries[event.id] {
                written.itemId = itemId
                entries[event.id] = written
            } else if let before {
                entries[event.id] = WrittenEvent(
                    itemId: before.itemId, title: before.title, times: before.times, timeZone: zone.identifier)
            } else if unseen.contains(event.id) {
                entries[event.id] = record.entries[event.id] ?? WrittenEvent(
                    itemId: nil, title: event.title, times: times[event.id]!, timeZone: zone.identifier)
            }
        }
        let emptied = Set((record.emptied ?? []) + [left].compactMap { $0 }).subtracting([calendar.id]).sorted()
        let updated = CalendarRecord(
            calendarId: calendar.id, title: calendar.title, emptied: emptied.isEmpty ? nil : emptied,
            plans: known.plans, entries: entries)
        try records.write(updated)
        try cleanOthers(updated)
    }

    // One that can't be read leaves the calendar, whose entries are then known by their markers. Without
    // it, orNone: as after a reinstall, the calendar is found by the wanted entries
    private func readRecord(orNone: Bool) throws -> (record: CalendarRecord, isDamaged: Bool) {
        do {
            return (try records.read(), false)
        } catch {
            let id = records.calendarId
            guard id != nil || orNone else { throw failure("reading the record", error) }
            log(error, as: "reading the record")
            return (CalendarRecord(calendarId: id), true)
        }
    }

    // The recorded calendar, else another one of ours, else a new one. One that was recorded and can't
    // be found is never made again: its account can be signed out or still downloading, so the record
    // stays for when it is back.
    // Two iPhones on one account can each have made one, and each empties the other's. The first to do
    // so wins: the other phone finds its own without entries and moves. left: the calendar it moved
    // from, when nothing is in it
    private func calendarToUpdate(
        _ record: CalendarRecord, wanted: [String: EventTimes], isDamaged: Bool
    ) throws -> (calendar: StoredCalendar, isAdopted: Bool, left: String?) {
        let recorded = recordedCalendar(record)
        let others = otherCalendars(record)
        var isEmpty = false
        if let recorded {
            // Of a damaged record nothing tells which entries were written
            guard !others.isEmpty, !record.entries.isEmpty else { return (recorded, isDamaged, nil) }
            let found = try search(recorded, searchRange([], record, reach: farReach))
            let existing = found + (try recordedEvents(record, in: recorded, missingFrom: found))
            let own = try calendarChanges(
                wanted: [], existing: existing, record: record.entries, timeZone: timeZone()).remove
            guard own.isEmpty else { return (recorded, false, nil) }
            isEmpty = existing.isEmpty
        }
        for other in others {
            do {
                guard let ours = try examine(other, record, wanted: wanted), ours.isOurs else { continue }
                return (ours.calendar, true, isEmpty ? recorded?.id : nil)
            } catch {
                // It must not keep the recorded one from being updated
                guard recorded != nil else { throw error }
                log(error)
            }
        }
        if let recorded { return (recorded, false, nil) }
        guard record.calendarId == nil else { throw CalendarSyncError.calendarGone }
        return (try makeCalendar(), false, nil)
    }

    // A failure waits for the next update. The calendars stay, also empty: their account may still be
    // downloading events of the runner.
    private func cleanOthers(_ known: CalendarRecord) throws {
        var record = known
        var isDone = true
        for calendar in otherCalendars(known) {
            let emptied = record.emptied
            do {
                guard let other = try examine(calendar, known), !other.own.isEmpty else { continue }
                if other.canGo {
                    // Before the commit: once empty, nothing else tells it is ours
                    record.emptied = Set((emptied ?? []) + [calendar.id]).sorted()
                    try records.write(record)
                }
                try commit { try removeEvents(other.own) }
            } catch {
                log(error)
                isDone = false
                record.emptied = emptied
                try records.write(record)
            }
        }
        if isDone {
            record.plans = nil
            try records.write(record)
        }
    }

    private func removeOwn() throws {
        let (record, isDamaged) = try readRecord(orNone: false)
        guard record.calendarId != nil else { return } // It never made one here
        try begin()
        var failed: Error?
        for calendar in otherCalendars(record) {
            var isShared = false
            do {
                guard let other = try examine(calendar, record) else { continue }
                isShared = other.holdsOtherPlans
                try remove(other)
            } catch {
                log(error)
                if !isShared { failed = error }
            }
        }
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
            if isDamaged { try expectKnown(own, in: existing) }
            let holdsOthers = !Set(existing.map(\.itemId)).isSubset(of: own)
            try remove(Cleaning(
                calendar: calendar, own: Set(own), holdsOtherPlans: false, isOurs: true, canGo: !holdsOthers))
        }
        // The record stays, to try again
        if let failed { throw failed }
        records.clear()
    }

    // Without the record, and when the account dropped the markers, nothing tells our entries from the
    // runner's events
    private func expectKnown(_ own: [String], in existing: [ExistingEvent]) throws {
        if own.isEmpty && !existing.isEmpty {
            throw failure("searching the calendar", CalendarStoreError.missedEvents)
        }
    }

    private func remove(_ cleaning: Cleaning) throws {
        if cleaning.canGo {
            do {
                return try commit {
                    try step("removing the calendar") { try store.removeCalendar(cleaning.calendar.id) }
                }
            } catch let error as CalendarSyncError where error.isRefusal {
                log(error) // It stays, without our events
            }
        }
        try commit { try removeEvents(cleaning.own) }
    }

    private func recordedCalendar(_ record: CalendarRecord) -> StoredCalendar? {
        store.calendars().first { $0.id == record.calendarId }
    }

    // A full sync, a reinstall or another device can leave a calendar of ours that is not the recorded
    // one. A partner's shared one has the same title and markers of the app too, but of other plans. Only
    // a partner with a plan from the same exported file has the same. Their entries go, and with enough of
    // them their calendar can be taken over or deleted; their other events stay.
    private func otherCalendars(_ record: CalendarRecord) -> [StoredCalendar] {
        store.calendars()
            .filter { $0.id != record.calendarId && $0.isWritable && [Self.title, record.title].contains($0.title) }
            .sorted { $0.id < $1.id }
    }

    // What is ours in another calendar; nil when nothing is
    private func examine(
        _ calendar: StoredCalendar, _ record: CalendarRecord, wanted: [String: EventTimes] = [:]
    ) throws -> Cleaning? {
        let plans = record.knownPlans
        let existing = try search(calendar, searchRange([], record, reach: farReach))
        let withMarker = existing.filter { entryId($0.url) != nil }
        let marked = withMarker.filter { entryId($0.url).flatMap(planId).map(plans.contains) ?? false }
        let wasEmptied = record.emptied?.contains(calendar.id) == true
        guard !marked.isEmpty || wasEmptied else { return nil }
        let held = Set(marked.compactMap { entryId($0.url) })
        let holdsOtherPlans = marked.count < withMarker.count
        let isOurs = !holdsOtherPlans
            && [record.entries.mapValues(\.times), wanted].contains { isEnough(held, of: $0) }
        let own = Set(marked.map(\.itemId))
        let holdsOthers = !Set(existing.map(\.itemId)).isSubset(of: own)
        return Cleaning(
            calendar: calendar, own: own, holdsOtherPlans: holdsOtherPlans, isOurs: isOurs,
            canGo: isOurs && !holdsOthers || wasEmptied && existing.isEmpty && !record.entries.isEmpty)
    }

    // See isOurs
    private func isEnough(_ held: Set<String>, of entries: [String: EventTimes]) -> Bool {
        let since = now().addingTimeInterval(-alwaysThere)
        let recent = entries.filter { $0.value.start >= since }
        let counted = Set((recent.isEmpty ? entries : recent).keys)
        return counted.count >= 4 && counted.intersection(held).count * 2 >= counted.count
    }

    private func search(_ calendar: StoredCalendar, _ range: DateInterval) throws -> [ExistingEvent] {
        try step("searching the calendar") { try store.events(in: calendar.id, range) }
    }

    // Those the search didn't return, such as one the runner moved years away
    private func recordedEvents(
        _ record: CalendarRecord, in calendar: StoredCalendar, missingFrom found: [ExistingEvent]
    ) throws -> [ExistingEvent] {
        try step("searching the calendar") {
            try Set(record.entries.values.compactMap(\.itemId)).subtracting(found.map(\.itemId)).compactMap {
                guard let item = try store.event($0), item.calendar == calendar.id else { return nil }
                return item.event
            }
        }
    }

    private func removeEvents(_ itemIds: some Sequence<String>) throws {
        for itemId in itemIds {
            try step("removing an event") {
                do {
                    try store.removeEvent(itemId)
                } catch CalendarStoreError.noSuchEvent {
                    // Done: a moved occurrence of a series can go with it
                }
            }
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
                log(error)
            }
        }
        throw CalendarSyncError.noAccount
    }

    private func searchRange(_ times: [EventTimes], _ record: CalendarRecord, reach: TimeInterval) -> DateInterval {
        let all = times + record.entries.values.map(\.times)
        let today = now()
        let start = all.map(\.start).reduce(today, min).addingTimeInterval(-reach)
        let end = all.map(\.end).reduce(today, max).addingTimeInterval(reach)
        return DateInterval(
            start: max(start, today.addingTimeInterval(-farReach)), end: min(end, today.addingTimeInterval(farReach)))
    }

    // All of the changes or none
    private func commit(_ changes: () throws -> Void) throws {
        do {
            try changes()
            try step("saving the calendar") { try store.commit() }
        } catch {
            store.reset()
            throw error
        }
    }

    // step: where another error than the sync's own happened
    @discardableResult
    func log(_ error: Error, as step: String = "keeping the calendar") -> CalendarSyncError {
        let known: CalendarSyncError
        if case CalendarChangesError.invalid(let rule, let index) = error {
            known = .invalidEvent(rule: rule, index: index)
        } else {
            known = error as? CalendarSyncError ?? failure(step, error)
        }
        logLine(known.message)
        return known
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
        isRepeating(occurrences) ? nil : occurrences.first
    }
}

// What an account can make of an event it stores; see WrittenEvent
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
        let events: [WantedEvent]
        do {
            // JSONSerialization raises an exception Swift can't catch
            guard let raw = call.getArray("events"), JSONSerialization.isValidJSONObject(raw) else {
                throw CalendarChangesError.invalid("not a list")
            }
            events = try decodeWantedEvents(JSONSerialization.data(withJSONObject: raw))
        } catch {
            return settle(call, .failure(sync.log(error)))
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
