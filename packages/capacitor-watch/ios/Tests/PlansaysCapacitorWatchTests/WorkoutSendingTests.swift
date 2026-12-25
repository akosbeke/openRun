import HealthKit
import WorkoutKit
import XCTest
@testable import PlansaysCapacitorWatch

private actor FakeScheduler: WorkoutScheduling {
    private var listed: Set<UUID>
    private var dropsLeft: [UUID: Int]
    // How many times the list is read before it shows what was scheduled
    private var readsUntilListed: Int
    private(set) var calls: [String] = []

    init(listed: Set<UUID> = [], drops: [UUID: Int] = [:], readsUntilListed: Int = 0) {
        self.listed = listed
        dropsLeft = drops
        self.readsUntilListed = readsUntilListed
    }

    func scheduledIds() -> Set<UUID> {
        if readsUntilListed > 0 {
            readsUntilListed -= 1
            return []
        }
        return listed
    }

    func schedule(_ plan: WorkoutPlan, at date: DateComponents) {
        calls.append("schedule \(plan.id)")
        if let left = dropsLeft[plan.id], left > 0 {
            dropsLeft[plan.id] = left - 1
        } else {
            listed.insert(plan.id)
        }
    }

    func remove(_ plan: WorkoutPlan, at date: DateComponents) {
        calls.append("remove \(plan.id)")
        listed.remove(plan.id)
    }
}

final class WorkoutSendingTests: XCTestCase {
    private let first = workout(day: 1)
    private let second = workout(day: 2)

    private static func workout(day: Int) -> (plan: WorkoutPlan, date: DateComponents) {
        let run = CustomWorkout(activity: .running, location: .outdoor, displayName: "Easy run")
        return (WorkoutPlan(.custom(run), id: UUID()), DateComponents(year: 2027, month: 1, day: day))
    }

    private func send(_ scheduler: FakeScheduler, limit: Duration = .milliseconds(50)) async -> Set<UUID> {
        await WorkoutSending(scheduler: scheduler, limit: limit, interval: .milliseconds(1)).send([first, second])
    }

    func testMissesNothingWhenEveryWorkoutIsListed() async {
        let scheduler = FakeScheduler()
        let missing = await send(scheduler)
        let calls = await scheduler.calls
        XCTAssertEqual(missing, [])
        XCTAssertEqual(calls, ["schedule \(first.plan.id)", "schedule \(second.plan.id)"])
    }

    func testWaitsForAListThatIsLateWithoutSchedulingTwice() async {
        let scheduler = FakeScheduler(readsUntilListed: 3)
        let missing = await send(scheduler, limit: .seconds(5))
        let calls = await scheduler.calls
        XCTAssertEqual(missing, [])
        XCTAssertEqual(calls.count, 2)
    }

    func testSchedulesADroppedWorkoutOnceMoreInPlaceOfTheFirst() async {
        let scheduler = FakeScheduler(drops: [second.plan.id: 1])
        let missing = await send(scheduler)
        let calls = await scheduler.calls
        XCTAssertEqual(missing, [])
        XCTAssertEqual(calls.suffix(2), ["remove \(second.plan.id)", "schedule \(second.plan.id)"])
        XCTAssertEqual(calls.count, 4)
    }

    func testReportsAWorkoutThatIsDroppedAgain() async {
        let scheduler = FakeScheduler(drops: [second.plan.id: 2])
        let missing = await send(scheduler)
        let calls = await scheduler.calls
        XCTAssertEqual(missing, [second.plan.id])
        XCTAssertEqual(calls.count, 4)
    }

    func testDoesNotTakeOtherWorkoutsInTheListForItsOwn() async {
        let scheduler = FakeScheduler(listed: [UUID(), UUID()], drops: [first.plan.id: 2, second.plan.id: 2])
        let missing = await send(scheduler)
        XCTAssertEqual(missing, [first.plan.id, second.plan.id])
    }

    func testHasNothingToCheckWithoutWorkouts() async {
        let scheduler = FakeScheduler()
        let missing = await WorkoutSending(scheduler: scheduler).send([])
        let calls = await scheduler.calls
        XCTAssertEqual(missing, [])
        XCTAssertEqual(calls, [])
    }
}
