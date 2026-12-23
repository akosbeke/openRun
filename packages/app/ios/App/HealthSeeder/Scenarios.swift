import HealthKit

enum Scenario: String {
    case outdoorRun, indoorRun, noHeartRate, oldRun, oldRunCopy, oldRunUnlinked, hike, deleteLast
}

enum ScenarioError: Error, CustomStringConvertible {
    case workoutNotSaved, nothingToDelete

    var description: String {
        switch self {
        case .workoutNotSaved: "the workout was not saved"
        case .nothingToDelete: "no seeded workout to delete"
        }
    }
}

private let scenarioKey = "run.plansays.healthseeder.scenario"

let seederTypes: [HKSampleType] = [
    .workoutType(), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.heartRate), HKQuantityType(.workoutEffortScore),
]

private struct RunSpec {
    var startedAgo: TimeInterval
    var meters: Double
    var movingSeconds: Int
    var indoor = false
    var pause: (at: Int, length: Int)?
    var heartRate: ClosedRange<Double>?
    var effort: Double?
    var ascentM: Double?
    var descentM: Double?
    var linked = true
    var activityType = HKWorkoutActivityType.running
}

private func spec(for scenario: Scenario) -> RunSpec? {
    switch scenario {
    case .outdoorRun:
        RunSpec(startedAgo: 86_400, meters: 5000, movingSeconds: 1650, pause: (900, 60), heartRate: 140...175, effort: 6, ascentM: 120, descentM: 118)
    case .indoorRun:
        RunSpec(startedAgo: 7200, meters: 6000, movingSeconds: 2160, indoor: true, heartRate: 150...150)
    case .noHeartRate:
        RunSpec(startedAgo: 172_800, meters: 4000, movingSeconds: 1440)
    case .oldRun:
        RunSpec(startedAgo: 40 * 86_400, meters: 10_000, movingSeconds: 3300, heartRate: 140...170)
    case .oldRunCopy:
        RunSpec(startedAgo: 40 * 86_400, meters: 9_950, movingSeconds: 3300)
    case .oldRunUnlinked:
        RunSpec(startedAgo: 40 * 86_400, meters: 10_000, movingSeconds: 3300, linked: false)
    case .hike:
        RunSpec(startedAgo: 3 * 86_400, meters: 12_000, movingSeconds: 10_800, heartRate: 110...150, ascentM: 640, activityType: .hiking)
    case .deleteLast:
        nil
    }
}

func seed(_ scenario: Scenario, store: HKHealthStore, now: Date) async throws {
    guard let run = spec(for: scenario) else {
        try await deleteLast(store: store)
        return
    }
    try await write(run, scenario: scenario, store: store, now: now)
}

func clear(store: HKHealthStore) async throws {
    let seeded = HKQuery.predicateForObjects(withMetadataKey: scenarioKey)
    for type in seederTypes {
        _ = try await store.deleteObjects(of: type, predicate: seeded)
    }
}

private func write(_ run: RunSpec, scenario: Scenario, store: HKHealthStore, now: Date) async throws {
    let step = 5
    let start = now.addingTimeInterval(-run.startedAgo)
    let pauseLength = run.pause?.length ?? 0
    let end = start.addingTimeInterval(TimeInterval(run.movingSeconds + pauseLength))
    let meta: [String: Any] = [scenarioKey: scenario.rawValue]

    // Moving time t maps to wall time; the pause sits between two samples.
    func wall(_ t: Int, endOfSample: Bool) -> Date {
        let paused = run.pause.map { endOfSample ? t > $0.at : t >= $0.at } ?? false
        return start.addingTimeInterval(TimeInterval(t + (paused ? pauseLength : 0)))
    }

    let count = run.movingSeconds / step
    var samples: [HKSample] = []
    let distanceType = HKQuantityType(.distanceWalkingRunning)
    let heartType = HKQuantityType(.heartRate)
    for i in 0..<count {
        let from = wall(i * step, endOfSample: false)
        let to = wall((i + 1) * step, endOfSample: true)
        samples.append(HKQuantitySample(
            type: distanceType, quantity: HKQuantity(unit: .meter(), doubleValue: run.meters / Double(count)),
            start: from, end: to, metadata: meta))
        if let range = run.heartRate {
            let fraction = count > 1 ? Double(i) / Double(count - 1) : 0
            let bpm = range.lowerBound + (range.upperBound - range.lowerBound) * fraction
            samples.append(HKQuantitySample(
                type: heartType, quantity: HKQuantity(unit: HKUnit.count().unitDivided(by: .minute()), doubleValue: bpm),
                start: from, end: to, metadata: meta))
        }
    }

    let configuration = HKWorkoutConfiguration()
    configuration.activityType = run.activityType
    configuration.locationType = run.indoor ? .indoor : .outdoor
    let builder = HKWorkoutBuilder(healthStore: store, configuration: configuration, device: nil)
    try await builder.beginCollection(at: start)
    if run.linked {
        try await builder.addSamples(samples)
    } else {
        try await store.save(samples)
    }
    if let pause = run.pause {
        let pausedAt = wall(pause.at, endOfSample: true)
        try await builder.addWorkoutEvents([
            HKWorkoutEvent(type: .pause, dateInterval: DateInterval(start: pausedAt, duration: 0), metadata: nil),
            HKWorkoutEvent(type: .resume, dateInterval: DateInterval(start: pausedAt.addingTimeInterval(TimeInterval(pause.length)), duration: 0), metadata: nil),
        ])
    }
    var workoutMeta = meta
    if run.indoor { workoutMeta[HKMetadataKeyIndoorWorkout] = true }
    if let ascent = run.ascentM {
        workoutMeta[HKMetadataKeyElevationAscended] = HKQuantity(unit: .meter(), doubleValue: ascent)
    }
    if let descent = run.descentM {
        workoutMeta[HKMetadataKeyElevationDescended] = HKQuantity(unit: .meter(), doubleValue: descent)
    }
    try await builder.addMetadata(workoutMeta)
    try await builder.endCollection(at: end)
    guard let workout = try await builder.finishWorkout() else { throw ScenarioError.workoutNotSaved }

    if let effort = run.effort {
        let sample = HKQuantitySample(
            type: HKQuantityType(.workoutEffortScore), quantity: HKQuantity(unit: .appleEffortScore(), doubleValue: effort),
            start: start, end: end, metadata: meta)
        try await store.relateWorkoutEffortSample(sample, with: workout, activity: nil)
    }
}

private func deleteLast(store: HKHealthStore) async throws {
    let latest = HKSampleQueryDescriptor(
        predicates: [.workout(HKQuery.predicateForObjects(withMetadataKey: scenarioKey))],
        sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)], limit: 1)
    guard let workout = try await latest.result(for: store).first else { throw ScenarioError.nothingToDelete }
    let interval = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: [])
    let seeded = HKQuery.predicateForObjects(withMetadataKey: scenarioKey)
    let both = NSCompoundPredicate(andPredicateWithSubpredicates: [interval, seeded])
    for type in seederTypes {
        _ = try await store.deleteObjects(of: type, predicate: both)
    }
}
