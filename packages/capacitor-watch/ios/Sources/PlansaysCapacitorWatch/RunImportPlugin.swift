import Capacitor
import Foundation
import HealthKit
import UserNotifications
import WorkoutKit

enum RunReadError: Error {
    case unfinishedStep
    // A run whose track was not read although the caller gave up on reading it
    case trackUnread
    // Health is read again only after the runner allowed it
    case askedAgain
}

@objc(RunImportPlugin)
public class RunImportPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RunImportPlugin"
    public let jsName = "RunImport"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestHistoryAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setEnabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "foundRuns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "foundActivities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "historyCount", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "historyRuns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "markHandled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deletedRuns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "confirmDeleted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "efforts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "birthDate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finished", returnType: CAPPluginReturnPromise)
    ]

    private static let healthStore = HKHealthStore()
    private static let gate = ObserverGate()
    private static let effortType = HKQuantityType(.workoutEffortScore)
    private static let observedTypes: [HKSampleType] = [.workoutType(), effortType]
    private static let distanceType = HKQuantityType(.distanceWalkingRunning)
    private static let heartRateType = HKQuantityType(.heartRate)
    private static let readTypes: Set<HKObjectType> = [
        .workoutType(), effortType, distanceType, heartRateType, HKCharacteristicType(.dateOfBirth)
    ]
    private static let historyReadTypes: Set<HKObjectType> = [.workoutType(), distanceType, heartRateType]
    private static let notificationRelay = NotificationRelay()

    // Main-queue state: the observer queries by type and events raised before the plugin loaded.
    private static var observers: [String: HKObserverQuery] = [:]
    private static weak var loaded: RunImportPlugin?
    private static var unsent = PendingEvents()

    // Call on every launch from didFinishLaunching: background delivery needs the observer
    // queries registered before launch finishes, so they are registered right here.
    public static func startObserving() {
        UNUserNotificationCenter.current().delegate = notificationRelay
        guard HKHealthStore.isHealthDataAvailable() else { return }
        if Thread.isMainThread {
            observe()
        } else {
            DispatchQueue.main.async { observe() }
        }
    }

    private static func observe() {
        do {
            guard try RunImportStore.shared.enabled(), try RunImportStore.shared.askAgain() != .all else { return }
        } catch {
            return NSLog("RunImport: could not read the import switch: \(error.localizedDescription)")
        }
        for type in observedTypes where observers[type.identifier] == nil {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { query, completion, error in
                if let error {
                    // Before authorization the query fails; drop it so authorizing registers it again.
                    NSLog("RunImport: observer for \(type.identifier) failed: \(error.localizedDescription)")
                    completion()
                    return DispatchQueue.main.async {
                        if observers[type.identifier] === query {
                            healthStore.stop(query)
                            observers[type.identifier] = nil
                        }
                    }
                }
                gate.add(completion)
                emit("runsChanged", [:])
            }
            observers[type.identifier] = query
            healthStore.execute(query)
            healthStore.enableBackgroundDelivery(for: type, frequency: .immediate) { _, error in
                if let error {
                    NSLog("RunImport: background delivery for \(type.identifier) failed: \(error.localizedDescription)")
                }
            }
        }
    }

    private static func stopObserving() async throws {
        await MainActor.run {
            observers.values.forEach { healthStore.stop($0) }
            observers = [:]
        }
        gate.finishAll()
        var firstError: Error?
        for type in observedTypes {
            do {
                try await healthStore.disableBackgroundDelivery(for: type)
            } catch {
                firstError = firstError ?? error
            }
        }
        if let firstError { throw firstError }
    }

    // Events are retained until the web app listens; before the plugin loads they wait here.
    fileprivate static func emit(_ event: String, _ data: JSObject) {
        DispatchQueue.main.async {
            if let loaded {
                loaded.notifyListeners(event, data: data, retainUntilConsumed: true)
            } else {
                unsent.append(event, data)
            }
        }
    }

    override public func load() {
        Self.loaded = self
        Self.unsent.drain().forEach { notifyListeners($0.event, data: $0.data, retainUntilConsumed: true) }
    }

    @objc func status(_ call: CAPPluginCall) {
        run(call) { try await Self.status() }
    }

    @objc func requestAuthorization(_ call: CAPPluginCall) {
        run(call, needsHealth: true) {
            try await Self.healthStore.requestAuthorization(toShare: [], read: Self.readTypes)
            try RunImportStore.shared.readBackAllowed()
            try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
            Self.startObserving()
            return try await Self.status()
        }
    }

    @objc func requestHistoryAuthorization(_ call: CAPPluginCall) {
        run(call, needsHealth: true) {
            try await Self.healthStore.requestAuthorization(toShare: [], read: Self.historyReadTypes)
            try RunImportStore.shared.historyAllowed()
            Self.startObserving()
            return try await Self.status()
        }
    }

    @objc func setEnabled(_ call: CAPPluginCall) {
        guard let enabled = call.getBool("enabled") else {
            return call.reject("enabled must be true or false", "failed")
        }
        run(call, needsHealth: true) {
            try RunImportStore.shared.setEnabled(enabled)
            if enabled {
                Self.startObserving()
            } else {
                try await Self.stopObserving()
            }
            return [:]
        }
    }

    // Forgets the import record and treats Health as never asked. Every Health read starts only below
    // the level this sets, so a failed stop is only logged. A picked export that stays is health data,
    // so that rejects.
    @objc func reset(_ call: CAPPluginCall) {
        run(call) {
            try RunImportStore.shared.reset()
            if HKHealthStore.isHealthDataAvailable() {
                do {
                    try await Self.stopObserving()
                } catch {
                    NSLog("RunImport: observers not stopped after a reset: \(error.localizedDescription)")
                }
            }
            let center = UNUserNotificationCenter.current()
            center.removeAllPendingNotificationRequests()
            center.removeAllDeliveredNotifications()
            try removePickedFiles(in: FileManager.default.temporaryDirectory)
            return [:]
        }
    }

    @objc func foundRuns(_ call: CAPPluginCall) {
        Self.gate.claim()
        run(call, needsHealth: true) {
            guard try RunImportStore.shared.enabled(), try RunImportStore.shared.askAgain() != .all
            else { return ["runs": [JSObject](), "failed": 0, "unreadable": [JSObject]()] }
            let handled = try RunImportStore.shared.handledIds()
            let handledBefore = try RunImportStore.shared.handledBefore()
            let resetAt = try RunImportStore.shared.resetAt()
            let cutoff = Date().addingTimeInterval(-Double(importKeepDays) * 24 * 60 * 60)
            let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
                HKQuery.predicateForSamples(withStart: cutoff, end: nil),
                HKQuery.predicateForWorkouts(with: .running)
            ])
            let workouts = try await HKSampleQueryDescriptor(
                predicates: [.workout(predicate)], sortDescriptors: [SortDescriptor(\.endDate)]
            ).result(for: Self.healthStore)

            var runs: [JSObject] = []
            var failed = 0
            var unreadable: [JSObject] = []
            for workout in workouts where !handled.contains(workout.uuid.uuidString) {
                if endedBeforeRecovery(workout.endDate, handledBefore: handledBefore) { continue }
                // A run started in the Workout app has no plan and no planned steps; one from before a
                // reset counts as such, since its plan is deleted.
                let planId: String?
                switch try await startedBeforeReset(workout.startDate, resetAt: resetAt)
                    ? .notFromPlan : lookUpPlan({ try await workout.workoutPlan }) {
                case .found(let plan):
                    planId = plan.id.uuidString
                case .notFromPlan:
                    planId = nil
                case .failed(let error):
                    let nsError = error as NSError
                    NSLog("RunImport: plan of workout \(workout.uuid) not read: \(nsError.domain) \(nsError.code)")
                    switch failedLookupDecision(workoutEnd: workout.endDate, now: Date()) {
                    case .retry:
                        // Not acked, so the workout is tried again on a later pass.
                        failed += 1
                    case .giveUp:
                        // Sent whole, so the app records the run without its plan.
                        guard let run = try await Self.runObject(workout, giveUpTrack: true) else {
                            throw RunReadError.trackUnread
                        }
                        unreadable.append(run)
                    }
                    continue
                }
                var steps: [JSObject] = []
                if planId != nil {
                    switch stepsDecision(Self.steps(of: workout), workoutEnd: workout.endDate, now: Date()) {
                    case .notYet:
                        // Not acked, so the run comes back on a later pass.
                        continue
                    case .unreadable:
                        // Sent without steps, which the engine treats as no match.
                        break
                    case .read(let recorded):
                        steps = recorded.map { ["durationS": $0.durationS, "distanceM": $0.distanceM] }
                    }
                }
                let giveUpTrack = failedLookupDecision(workoutEnd: workout.endDate, now: Date()) == .giveUp
                guard var run = try await Self.runObject(workout, giveUpTrack: giveUpTrack) else {
                    // Not acked, so the workout is tried again on a later pass.
                    failed += 1
                    continue
                }
                run["steps"] = steps
                if let planId { run["planId"] = planId }
                runs.append(run)
            }
            return ["runs": runs, "failed": failed, "unreadable": unreadable]
        }
    }

    // Workouts that are not runs, from the import window. No plan, track or effort; they are
    // acknowledged with markHandled like runs.
    @objc func foundActivities(_ call: CAPPluginCall) {
        Self.gate.claim()
        run(call, needsHealth: true) {
            guard try RunImportStore.shared.enabled(), try RunImportStore.shared.askAgain() != .all
            else { return ["activities": [JSObject]()] }
            let handled = try RunImportStore.shared.handledIds()
            let handledBefore = try RunImportStore.shared.handledBefore()
            let cutoff = Date().addingTimeInterval(-Double(importKeepDays) * 24 * 60 * 60)
            let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
                HKQuery.predicateForSamples(withStart: cutoff, end: nil),
                NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForWorkouts(with: .running))
            ])
            let workouts = try await HKSampleQueryDescriptor(
                predicates: [.workout(predicate)], sortDescriptors: [SortDescriptor(\.endDate)]
            ).result(for: Self.healthStore)
            let activities = workouts.compactMap { workout -> JSObject? in
                guard !handled.contains(workout.uuid.uuidString),
                      !endedBeforeRecovery(workout.endDate, handledBefore: handledBefore),
                      let type = activityType(workout.workoutActivityType)
                else { return nil }
                return Self.activityObject(workout, type: type)
            }
            return ["activities": activities]
        }
    }

    @objc func historyCount(_ call: CAPPluginCall) {
        run(call, needsHealth: true) {
            let before = historyCutoff(now: Date())
            if try RunImportStore.shared.askAgain() == .all {
                return ["total": 0, "before": ISO8601DateFormatter().string(from: before)]
            }
            let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
                HKQuery.predicateForWorkouts(with: .running),
                historyEnds(before: before)
            ])
            let workouts = try await HKSampleQueryDescriptor(predicates: [.workout(predicate)], sortDescriptors: [])
                .result(for: Self.healthStore)
            return ["total": workouts.count, "before": ISO8601DateFormatter().string(from: before)]
        }
    }

    // A past workout does not change, so a track still unreadable is saved empty.
    @objc func historyRuns(_ call: CAPPluginCall) {
        guard let before = call.getString("before").flatMap(parseIsoDate) else {
            return call.reject("before must be an ISO 8601 date", "failed")
        }
        guard let excluding = Self.uuids(call, "excluding") else {
            return call.reject("excluding must be an array of workout ids", "failed")
        }
        guard let limit = call.getInt("limit"), (1...50).contains(limit) else {
            return call.reject("limit must be a whole number from 1 to 50", "failed")
        }
        run(call, needsHealth: true) {
            if try RunImportStore.shared.askAgain() == .all { return ["runs": [JSObject]()] }
            // Inclusive: a copy ending in the same second as the last run of a page is read on the next.
            let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
                HKQuery.predicateForWorkouts(with: .running),
                historyEnds(before: before),
                NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForObjects(with: Set(excluding)))
            ])
            let workouts = try await HKSampleQueryDescriptor(
                predicates: [.workout(predicate)], sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)],
                limit: limit
            ).result(for: Self.healthStore)
            var runs: [JSObject] = []
            for workout in workouts {
                guard let run = try await Self.runObject(workout, giveUpTrack: true) else {
                    throw RunReadError.trackUnread
                }
                runs.append(run)
            }
            return ["runs": runs]
        }
    }

    @objc func markHandled(_ call: CAPPluginCall) {
        guard let ids = Self.workoutIds(call) else {
            return call.reject("workoutIds must be an array of workout ids", "failed")
        }
        run(call, needsHealth: true) {
            if try RunImportStore.shared.askAgain() == .all { return [:] }
            let predicate = HKQuery.predicateForObjects(with: Set(ids))
            let workouts = try await HKSampleQueryDescriptor(predicates: [.workout(predicate)], sortDescriptors: [])
                .result(for: Self.healthStore)
            let ends = Dictionary(uniqueKeysWithValues: workouts.map { ($0.uuid, $0.endDate) })
            // A workout no longer in HealthKit cannot come back; now keeps it at least as long.
            let now = Date()
            try RunImportStore.shared.markHandled(
                Dictionary(uniqueKeysWithValues: ids.map { ($0.uuidString, ends[$0] ?? now) }), now: now)
            return [:]
        }
    }

    // Deletions come only from HealthKit's deleted objects, never from a workout missing from a
    // read: a denied read returns nothing. Every workout type is queried, since activities are
    // stored too. The anchor is stored only once the app confirms it removed the workouts, so a
    // pass that fails half way is reported again.
    @objc func deletedRuns(_ call: CAPPluginCall) {
        run(call, needsHealth: true) {
            guard try RunImportStore.shared.askAgain() != .all else {
                throw RunReadError.askedAgain
            }
            let result = try await HKAnchoredObjectQueryDescriptor(
                predicates: [.workout()],
                anchor: try Self.storedDeletionAnchor()
            ).result(for: Self.healthStore)
            let anchor = try NSKeyedArchiver.archivedData(withRootObject: result.newAnchor, requiringSecureCoding: true)
            return [
                "workoutIds": result.deletedObjects.map { $0.uuid.uuidString },
                "anchor": anchor.base64EncodedString()
            ]
        }
    }

    @objc func confirmDeleted(_ call: CAPPluginCall) {
        guard let anchor = call.getString("anchor").flatMap({ Data(base64Encoded: $0) }),
              (try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: anchor)) != nil
        else {
            return call.reject("anchor must be an anchor returned by deletedRuns", "failed")
        }
        run(call, needsHealth: true) {
            try RunImportStore.shared.setDeletionAnchor(anchor)
            return [:]
        }
    }

    // An undecodable stored anchor starts over: the first query reports no deletions.
    private static func storedDeletionAnchor() throws -> HKQueryAnchor? {
        guard let data = try RunImportStore.shared.deletionAnchor() else { return nil }
        do {
            guard let anchor = try NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data) else {
                NSLog("RunImport: stored deletion anchor not decoded; starting over")
                return nil
            }
            return anchor
        } catch {
            NSLog("RunImport: stored deletion anchor not decoded; starting over: \(error.localizedDescription)")
            return nil
        }
    }

    @objc func efforts(_ call: CAPPluginCall) {
        guard let ids = Self.workoutIds(call) else {
            return call.reject("workoutIds must be an array of workout ids", "failed")
        }
        run(call, needsHealth: true) {
            guard try RunImportStore.shared.askAgain() == .no else { return ["efforts": [JSObject]()] }
            let efforts = await lookUpEfforts(ids, effort: Self.effort(of:))
            return ["efforts": efforts.map { item -> JSObject in
                var object: JSObject = ["workoutId": item.workoutId.uuidString]
                if let effort = item.effort { object["effort"] = effort }
                return object
            }]
        }
    }

    @objc func birthDate(_ call: CAPPluginCall) {
        run(call, needsHealth: true) {
            guard try RunImportStore.shared.birthDateReadable() else { return [:] }
            do {
                guard let birthDate = birthDateString(try Self.healthStore.dateOfBirthComponents()) else { return [:] }
                return ["birthDate": birthDate]
            } catch where isLocked(error) {
                throw error
            } catch {
                // Health has no birth date or its read was denied.
                NSLog("RunImport: birth date not read: \(error.localizedDescription)")
                return [:]
            }
        }
    }

    @objc func notify(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let title = call.getString("title"),
              let body = call.getString("body"), let route = call.getString("route")
        else {
            return call.reject("id, title, body and route must be strings", "failed")
        }
        run(call) {
            try await UNUserNotificationCenter.current()
                .add(Self.notification(id: id, title: title, body: body, route: route))
            return [:]
        }
    }

    // A tap opens the route in the web app.
    fileprivate static func notification(id: String, title: String, body: String, route: String) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = ["route": route]
        return UNNotificationRequest(identifier: id, content: content, trigger: nil)
    }

    @objc func finished(_ call: CAPPluginCall) {
        Self.gate.finishClaimed()
        call.resolve()
    }

    private func run(_ call: CAPPluginCall, needsHealth: Bool = false, _ body: @escaping () async throws -> JSObject) {
        if needsHealth && !HKHealthStore.isHealthDataAvailable() {
            return call.reject("health data is not available on this device", "unavailable")
        }
        Task {
            do {
                call.resolve(try await body())
            } catch {
                call.reject(error.localizedDescription, isLocked(error) ? "locked" : "failed", error)
            }
        }
    }

    private static func status() async throws -> JSObject {
        guard HKHealthStore.isHealthDataAvailable() else {
            return ["available": false, "asked": false, "historyAsked": false]
        }
        let request = try await healthStore.statusForAuthorizationRequest(toShare: [], read: readTypes)
        let history = try await healthStore.statusForAuthorizationRequest(toShare: [], read: historyReadTypes)
        let (asked, historyAsked) = askedStatus(
            try RunImportStore.shared.askAgain(), readBack: request == .unnecessary, history: history == .unnecessary)
        return ["available": true, "asked": asked, "historyAsked": historyAsked]
    }

    private static func workoutIds(_ call: CAPPluginCall) -> [UUID]? {
        uuids(call, "workoutIds")
    }

    private static func uuids(_ call: CAPPluginCall, _ key: String) -> [UUID]? {
        guard let raw = call.getArray(key, String.self) else { return nil }
        let ids = raw.compactMap(UUID.init(uuidString:))
        return ids.count == raw.count ? ids : nil
    }

    // The activity as the web app reads it: no track, no plan; optional fields only when Health has
    // a value above zero.
    private static func activityObject(_ workout: HKWorkout, type: String) -> JSObject {
        let source = workout.sourceRevision.source
        var activity: JSObject = [
            "workoutId": workout.uuid.uuidString,
            "start": ISO8601DateFormatter().string(from: workout.startDate),
            "end": ISO8601DateFormatter().string(from: workout.endDate),
            "type": type,
            "durationS": workout.duration,
            "source": ["bundleId": source.bundleIdentifier, "name": source.name]
        ]
        if let distance = workout.totalDistance?.doubleValue(for: .meter()), distance > 0 {
            activity["distanceM"] = distance
        }
        let heartRate = workout.statistics(for: heartRateType)
        let perMinute = HKUnit.count().unitDivided(by: .minute())
        if let average = heartRate?.averageQuantity()?.doubleValue(for: perMinute) { activity["avgHr"] = average }
        if let maximum = heartRate?.maximumQuantity()?.doubleValue(for: perMinute) { activity["maxHr"] = maximum }
        if let ascent = climb(workout.metadata).ascentM { activity["ascentM"] = ascent }
        return activity
    }

    // The run as the web app reads it, without its plan id and steps; nil when its track could
    // not be read and giveUpTrack is false, so the caller tries again later.
    private static func runObject(_ workout: HKWorkout, giveUpTrack: Bool) async throws -> JSObject? {
        let pauses = Self.pauses(of: workout)
        let source = workout.sourceRevision.source
        var run: JSObject = [
            "workoutId": workout.uuid.uuidString,
            "start": ISO8601DateFormatter().string(from: workout.startDate),
            "end": ISO8601DateFormatter().string(from: workout.endDate),
            "indoor": workout.metadata?[HKMetadataKeyIndoorWorkout] as? Bool ?? false,
            "distanceM": workout.statistics(for: distanceType)?.sumQuantity()?.doubleValue(for: .meter()) ?? 0,
            "movingS": movingSeconds(start: workout.startDate, end: workout.endDate, pauses: pauses),
            "elapsedS": workout.endDate.timeIntervalSince(workout.startDate),
            "source": ["bundleId": source.bundleIdentifier, "name": source.name]
        ]
        let climbed = climb(workout.metadata)
        if let ascent = climbed.ascentM { run["ascentM"] = ascent }
        if let descent = climbed.descentM { run["descentM"] = descent }
        do {
            run["track"] = try await track(of: workout, pauses: pauses).map { point -> JSObject in
                var object: JSObject = ["t": point.t, "d": point.d]
                if let hr = point.hr { object["hr"] = hr }
                return object
            }
        } catch where isLocked(error) {
            throw error
        } catch {
            NSLog("RunImport: track of workout \(workout.uuid) not read: \(error.localizedDescription)")
            guard giveUpTrack else { return nil }
            run["track"] = [JSObject]()
        }
        let readEfforts = try RunImportStore.shared.askAgain() == .no
        do {
            if readEfforts, let effort = try await effort(of: workout.uuid) {
                run["effort"] = effort
            }
        } catch {
            // A failed rating lookup must not hold back the run.
            NSLog("RunImport: effort of workout \(workout.uuid) not read: \(error.localizedDescription)")
        }
        return run
    }

    // Distance summed and heart rate averaged in 5 s buckets anchored at the workout start.
    private static func track(of workout: HKWorkout, pauses: [Pause]) async throws -> [TrackPoint] {
        let during = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate)
        func buckets(
            _ type: HKQuantityType, _ options: HKStatisticsOptions, _ unit: HKUnit, _ samples: NSPredicate
        ) async throws -> [Bucket] {
            try await HKStatisticsCollectionQueryDescriptor(
                predicate: .quantitySample(type: type, predicate: samples), options: options,
                anchorDate: workout.startDate, intervalComponents: DateComponents(second: Int(trackBucketSeconds))
            ).result(for: healthStore).statistics().compactMap { statistics in
                let quantity = options == .cumulativeSum ? statistics.sumQuantity() : statistics.averageQuantity()
                return quantity.map { Bucket(start: statistics.startDate, value: $0.doubleValue(for: unit)) }
            }
        }
        // The workout's own samples: Health adds up a second copy of the run saved by the same app.
        // Some apps save a run without linking its samples; those are found by time.
        var distance = try await buckets(
            distanceType, .cumulativeSum, .meter(), HKQuery.predicateForObjects(from: workout))
        if distance.isEmpty {
            distance = try await buckets(distanceType, .cumulativeSum, .meter(), during)
        }
        return trackPoints(
            distance: distance,
            heartRate: try await buckets(
                heartRateType, .discreteAverage, .count().unitDivided(by: .minute()), during),
            start: workout.startDate, pauses: pauses)
    }

    private static func steps(of workout: HKWorkout) -> StepsRead {
        do {
            let samples = try workout.workoutActivities.map { activity in
                guard let keyPath = activity.metadata?["WOIntervalStepKeyPath"] as? String else {
                    throw RunMappingError.badKeyPath("missing")
                }
                guard let end = activity.endDate else { throw RunReadError.unfinishedStep }
                return StepSample(
                    keyPath: keyPath, start: activity.startDate, end: end,
                    distanceM: activity.statistics(for: distanceType)?.sumQuantity()?.doubleValue(for: .meter()) ?? 0)
            }
            return .read(try recordedSteps(samples, pauses: pauses(of: workout)))
        } catch RunReadError.unfinishedStep {
            NSLog("RunImport: workout \(workout.uuid) still has an unfinished step; trying later")
            return .notYet
        } catch {
            NSLog("RunImport: steps of workout \(workout.uuid) not read: \(error)")
            return .unreadable
        }
    }

    private static func pauses(of workout: HKWorkout) -> [Pause] {
        var pauses: [Pause] = []
        var pausedSince: Date?
        for event in (workout.workoutEvents ?? []).sorted(by: { $0.dateInterval.start < $1.dateInterval.start }) {
            switch event.type {
            case .pause, .motionPaused:
                if pausedSince == nil { pausedSince = event.dateInterval.start }
            case .resume, .motionResumed:
                if let since = pausedSince {
                    pauses.append(Pause(start: since, end: event.dateInterval.start))
                    pausedSince = nil
                }
            default:
                break
            }
        }
        if let since = pausedSince {
            pauses.append(Pause(start: since, end: workout.endDate))
        }
        return pauses
    }

    // The runner's own Workout Effort rating; the latest one wins when it was changed.
    private static func effort(of workoutId: UUID) async throws -> Double? {
        try await withCheckedThrowingContinuation { continuation in
            var answered = false
            let query = HKWorkoutEffortRelationshipQuery(
                predicate: HKQuery.predicateForObject(with: workoutId), anchor: nil, options: .default
            ) { query, relationships, _, error in
                // A long-running query: only its first (initial) result is wanted.
                guard !answered else { return }
                answered = true
                healthStore.stop(query)
                if let error { return continuation.resume(throwing: error) }
                let rating = (relationships ?? [])
                    .flatMap { $0.samples ?? [] }
                    .compactMap { $0 as? HKQuantitySample }
                    .filter { $0.quantityType == effortType }
                    .max { $0.endDate < $1.endDate }
                continuation.resume(returning: rating?.quantity.doubleValue(for: .appleEffortScore()))
            }
            healthStore.execute(query)
        }
    }
}

extension RunImportStore {
    // Not Library/plansays: the web app loads every file in that folder as its own storage.
    static let shared = RunImportStore(
        directory: URL.libraryDirectory.appendingPathComponent("plansays-native", isDirectory: true),
        // Its name up to version 1.0.1, when the app was called openRun
        oldDirectory: URL.libraryDirectory.appendingPathComponent("openrun-native", isDirectory: true),
        onRecover: { before in
            NSLog("RunImport: the import state file was unreadable; moved aside and started over")
            let notice = recoveryNotice(
                before: before, timeZone: .current, words: LanguageStore.shared.words)
            let request = RunImportPlugin.notification(
                id: "import-recovered", title: notice.title, body: notice.body, route: "#/today")
            UNUserNotificationCenter.current().add(request) { error in
                if let error {
                    NSLog("RunImport: recovery notice not posted: \(error.localizedDescription)")
                }
            }
        })
}

enum StepsRead: Equatable {
    case read([RecordedStep])
    case unreadable
    case notYet
}

let unfinishedStepGrace: TimeInterval = 60 * 60

// A saved workout does not change, so a step still unfinished after the grace never will be.
func stepsDecision(_ read: StepsRead, workoutEnd: Date, now: Date) -> StepsRead {
    guard read == .notYet, now.timeIntervalSince(workoutEnd) > unfinishedStepGrace else { return read }
    return .unreadable
}

// One day inside the import window, so a run ending near the cutoff is read by one of the two when the
// first import pass comes within a day of the count. Whole seconds, so the ISO string historyCount
// returns is exactly the instant counted from.
func historyCutoff(now: Date) -> Date {
    let cutoff = now.addingTimeInterval(-Double(importKeepDays - 1) * 24 * 60 * 60)
    return Date(timeIntervalSinceReferenceDate: cutoff.timeIntervalSinceReferenceDate.rounded(.down))
}

// Ends are sent in whole seconds, so a cursor covers its whole second: an older run ending in it
// is not skipped. The count uses the same limit, so the first page reads exactly what it counted.
func historyEnds(before: Date) -> NSPredicate {
    NSPredicate(format: "%K < %@", HKPredicateKeyPathEndDate, before.addingTimeInterval(1) as NSDate)
}

enum FailedLookupDecision: Equatable {
    case retry
    case giveUp
}

let unreadableGiveUp: TimeInterval = 24 * 60 * 60

// A plan unreadable a day after the workout ended is not coming back; the app records the run
// without it.
func failedLookupDecision(workoutEnd: Date, now: Date) -> FailedLookupDecision {
    now.timeIntervalSince(workoutEnd) > unreadableGiveUp ? .giveUp : .retry
}

// WorkoutKit's import error for a workout not started from a scheduled plan (seen on device).
func isNotFromPlan(_ error: Error) -> Bool {
    let error = error as NSError
    return error.domain == "WorkoutKit.ImportError" && error.code == 3
}

enum PlanLookup<Plan> {
    case found(Plan)
    case notFromPlan
    case failed(Error)
}

// One workout whose plan cannot be read must not fail the pass; a locked phone still does.
func lookUpPlan<Plan>(_ read: () async throws -> Plan?) async throws -> PlanLookup<Plan> {
    do {
        guard let plan = try await read() else { return .notFromPlan }
        return .found(plan)
    } catch where isNotFromPlan(error) {
        return .notFromPlan
    } catch where isLocked(error) {
        throw error
    } catch {
        return .failed(error)
    }
}

// HealthKit's protected data is unavailable while the phone is locked.
func isLocked(_ error: Error) -> Bool {
    (error as? HKError)?.code == .errorDatabaseInaccessible
}

func endedBeforeRecovery(_ end: Date, handledBefore: Date?) -> Bool {
    guard let handledBefore else { return false }
    return end < handledBefore
}

func startedBeforeReset(_ start: Date, resetAt: Date?) -> Bool {
    guard let resetAt else { return false }
    return start < resetAt
}

func recoveryNotice(before: Date, timeZone: TimeZone, words: NativeLanguage) -> (title: String, body: String) {
    func format(_ pattern: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: words.language)
        formatter.timeZone = timeZone
        formatter.dateFormat = pattern
        return formatter.string(from: before)
    }
    let body = words.missedRuns.body
        .replacingOccurrences(of: "{time}", with: format(words.missedRuns.timeFormat))
        .replacingOccurrences(of: "{day}", with: format(words.missedRuns.dayFormat))
    return (words.missedRuns.title, body)
}

private final class NotificationRelay: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if let route = response.notification.request.content.userInfo["route"] as? String {
            RunImportPlugin.emit("notificationTap", ["route": route])
        }
        completionHandler()
    }
}

// A failed lookup leaves out only that workout's effort, so one bad rating cannot fail the others.
func lookUpEfforts(
    _ ids: [UUID], effort: (UUID) async throws -> Double?
) async -> [(workoutId: UUID, effort: Double?)] {
    var efforts: [(workoutId: UUID, effort: Double?)] = []
    for id in ids {
        do {
            efforts.append((id, try await effort(id)))
        } catch {
            NSLog("RunImport: effort of workout \(id) not read: \(error.localizedDescription)")
            efforts.append((id, nil))
        }
    }
    return efforts
}
