import Foundation
import WorkoutKit

// The part of WorkoutScheduler that sends workouts and lists them again
protocol WorkoutScheduling: Sendable {
    func scheduledIds() async -> Set<UUID>
    func schedule(_ plan: WorkoutPlan, at date: DateComponents) async
    func remove(_ plan: WorkoutPlan, at date: DateComponents) async
}

extension WorkoutScheduler: WorkoutScheduling {
    func scheduledIds() async -> Set<UUID> {
        await Set(scheduledWorkouts.map(\.plan.id))
    }
}

// Schedules workouts and checks that they were taken, as WorkoutKit gives no error for one it
// drops. Its list is the iPhone's: nothing tells whether a workout reached the watch.
struct WorkoutSending {
    let scheduler: WorkoutScheduling
    // How long the list may take to show what was scheduled
    var limit: Duration = .seconds(3)
    var interval: Duration = .milliseconds(100)

    // Returns the ids of the workouts that are still not listed after a second try
    func send(_ workouts: [(plan: WorkoutPlan, date: DateComponents)]) async -> Set<UUID> {
        for item in workouts { await scheduler.schedule(item.plan, at: item.date) }
        let ids = Set(workouts.map(\.plan.id))
        let missing = await unlisted(ids)
        guard !missing.isEmpty else { return [] }
        for item in workouts where missing.contains(item.plan.id) {
            // Taken off first, so one that was only listed late is not on the watch twice
            await scheduler.remove(item.plan, at: item.date)
            await scheduler.schedule(item.plan, at: item.date)
        }
        return await unlisted(ids)
    }

    private func unlisted(_ ids: Set<UUID>) async -> Set<UUID> {
        guard !ids.isEmpty else { return [] }
        let deadline = ContinuousClock.now + limit
        while true {
            let missing = await ids.subtracting(scheduler.scheduledIds())
            if missing.isEmpty || ContinuousClock.now >= deadline { return missing }
            try? await Task.sleep(for: interval)
        }
    }
}
