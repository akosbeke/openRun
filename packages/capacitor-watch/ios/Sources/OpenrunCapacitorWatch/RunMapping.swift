import Foundation

struct StepSample {
    let keyPath: String
    let start: Date
    let end: Date
    let distanceM: Double
}

struct Pause {
    let start: Date
    let end: Date
}

struct RecordedStep: Equatable {
    let durationS: Double
    let distanceM: Double
}

enum RunMappingError: Error {
    case badKeyPath(String)
}

// WOIntervalStepKeyPath is "section.iteration.step". Sections run warm-up, blocks, cool-down,
// so numeric order is planned order. Pauses are removed from each step's duration.
func recordedSteps(_ steps: [StepSample], pauses: [Pause]) throws -> [RecordedStep] {
    let ordered = try steps.map { (try keyPathOrder($0.keyPath), $0) }
        .sorted { $0.0.lexicographicallyPrecedes($1.0) }
    return ordered.map { _, step in
        let paused = pauses.reduce(0.0) { total, pause in
            total + max(0, min(step.end, pause.end).timeIntervalSince(max(step.start, pause.start)))
        }
        return RecordedStep(durationS: step.end.timeIntervalSince(step.start) - paused, distanceM: step.distanceM)
    }
}

private func keyPathOrder(_ keyPath: String) throws -> [Int] {
    let parts = keyPath.split(separator: ".", omittingEmptySubsequences: false).map { Int($0) }
    guard parts.count == 3, parts.allSatisfy({ ($0 ?? -1) >= 0 }) else {
        throw RunMappingError.badKeyPath(keyPath)
    }
    return parts.compactMap { $0 }
}
