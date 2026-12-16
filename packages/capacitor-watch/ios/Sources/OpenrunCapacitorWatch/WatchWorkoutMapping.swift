import Foundation
import HealthKit
import WorkoutKit

// Mirrors WatchWorkout in packages/engine/src/types.ts. The engine makes every training choice;
// this file only translates it into WorkoutKit.
struct WatchWorkoutInput: Decodable {
    enum Location: String, Decodable { case outdoor, indoor }

    struct Block: Decodable {
        let `repeat`: Int
        let steps: [Step]
    }

    let sessionId: String
    let date: String
    let name: String
    let location: Location
    let warmup: Step?
    let blocks: [Block]
    let cooldown: Step?
}

extension WatchWorkoutInput {
    enum Goal: Decodable, Equatable {
        case distance(metres: Double)
        case time(seconds: Double)
        case open

        private enum CodingKeys: String, CodingKey { case type, metres, seconds }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            switch try c.decode(String.self, forKey: .type) {
            case "distance": self = .distance(metres: try c.decode(Double.self, forKey: .metres))
            case "time": self = .time(seconds: try c.decode(Double.self, forKey: .seconds))
            case "open": self = .open
            case let other:
                throw DecodingError.dataCorruptedError(
                    forKey: .type, in: c, debugDescription: "unknown goal type \(other)")
            }
        }
    }

    enum GoalUnit: String, Decodable { case mi }

    enum Purpose: String, Decodable { case work, recovery }

    struct SpeedAlert: Decodable {
        let minKph: Double
        let maxKph: Double
    }

    struct Step: Decodable {
        let goal: Goal
        let goalUnit: GoalUnit?
        let purpose: Purpose
        let name: String
        let speedAlert: SpeedAlert?
    }
}

enum WatchMappingError: Error, Equatable {
    case invalid(String)
}

func decodeWatchWorkouts(_ data: Data) throws -> [WatchWorkoutInput] {
    do {
        return try JSONDecoder().decode([WatchWorkoutInput].self, from: data)
    } catch let error as DecodingError {
        throw WatchMappingError.invalid("malformed watch workout: \(error)")
    }
}

func scheduleDate(_ w: WatchWorkoutInput) throws -> DateComponents {
    guard let match = w.date.wholeMatch(of: #/(\d{4})-(\d{2})-(\d{2})/#),
          let year = Int(match.1), let month = Int(match.2), let dayOfMonth = Int(match.3) else {
        throw WatchMappingError.invalid("\(w.sessionId): date \(w.date) is not YYYY-MM-DD")
    }
    let day = DateComponents(year: year, month: month, day: dayOfMonth)
    guard day.isValidDate(in: Calendar(identifier: .gregorian)) else {
        throw WatchMappingError.invalid("\(w.sessionId): date \(w.date) is not a calendar day")
    }
    return day
}

func makeCustomWorkout(_ w: WatchWorkoutInput) throws -> CustomWorkout {
    let location: HKWorkoutSessionLocationType = w.location == .outdoor ? .outdoor : .indoor
    if w.warmup == nil && w.cooldown == nil && !w.blocks.contains(where: { !$0.steps.isEmpty }) {
        throw WatchMappingError.invalid("\(w.sessionId): a workout needs at least one step")
    }
    let blocks = try w.blocks.map { block in
        guard block.repeat >= 1 else {
            throw WatchMappingError.invalid("\(w.sessionId): a block must repeat at least once")
        }
        guard !block.steps.isEmpty else {
            throw WatchMappingError.invalid("\(w.sessionId): a block needs at least one step")
        }
        let steps = try block.steps.map { step in
            IntervalStep(
                step.purpose == .work ? .work : .recovery,
                step: try workoutStep(step, location: location, session: w.sessionId))
        }
        return IntervalBlock(steps: steps, iterations: block.repeat)
    }
    return CustomWorkout(
        activity: .running,
        location: location,
        displayName: w.name,
        warmup: try w.warmup.map { try workoutStep($0, location: location, session: w.sessionId) },
        blocks: blocks,
        cooldown: try w.cooldown.map { try workoutStep($0, location: location, session: w.sessionId) })
}

private func workoutStep(
    _ step: WatchWorkoutInput.Step, location: HKWorkoutSessionLocationType, session: String
) throws -> WorkoutStep {
    let goal = try workoutGoal(step.goal, unit: step.goalUnit, session: session)
    guard CustomWorkout.supportsGoal(goal, activity: .running, location: location) else {
        throw WatchMappingError.invalid("\(session): the watch does not support the goal of \(step.name)")
    }
    var alert: SpeedRangeAlert?
    if let band = step.speedAlert {
        guard band.minKph.isFinite, band.maxKph.isFinite, band.minKph > 0, band.minKph <= band.maxKph else {
            throw WatchMappingError.invalid("\(session): \(step.name) has an invalid speed range")
        }
        let speed = SpeedRangeAlert.speed(band.minKph...band.maxKph, unit: .kilometersPerHour, metric: .current)
        guard CustomWorkout.supportsAlert(speed, activity: .running, location: location) else {
            throw WatchMappingError.invalid("\(session): the watch does not support the alert of \(step.name)")
        }
        alert = speed
    }
    return WorkoutStep(goal: goal, alert: alert, displayName: step.name)
}

// The engine's mile
private let metresPerMile = 1609.344

private func workoutGoal(
    _ goal: WatchWorkoutInput.Goal, unit: WatchWorkoutInput.GoalUnit?, session: String
) throws -> WorkoutGoal {
    switch goal {
    case .open:
        return .open
    case .distance(let metres):
        guard metres.isFinite, metres > 0 else {
            throw WatchMappingError.invalid("\(session): a distance must be positive")
        }
        guard unit == .mi else { return .distance(metres, .meters) }
        // Mile goals are whole half miles, which a plain division misses by a rounding error
        return .distance((metres / (metresPerMile / 2)).rounded() / 2, .miles)
    case .time(let seconds):
        guard seconds.isFinite, seconds > 0 else {
            throw WatchMappingError.invalid("\(session): a time must be positive")
        }
        return .time(seconds, .seconds)
    }
}
