import Capacitor
import Foundation
import WorkoutKit

@objc(WatchSchedulerPlugin)
public class WatchSchedulerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WatchSchedulerPlugin"
    public let jsName = "WatchScheduler"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "replaceAll", returnType: CAPPluginReturnPromise)
    ]
    private let pairing = WatchPairing()
    // A send may still be checking the list when the page reloads and asks for the next one
    private let sends = OneAtATime()

    @objc func status(_ call: CAPPluginCall) {
        Task {
            await self.resolveStatus(call, WorkoutScheduler.shared.authorizationState)
        }
    }

    @objc func requestAuthorization(_ call: CAPPluginCall) {
        Task {
            await self.resolveStatus(call, WorkoutScheduler.shared.requestAuthorization())
        }
    }

    @objc func replaceAll(_ call: CAPPluginCall) {
        let plans: [(sessionId: String, plan: WorkoutPlan, date: DateComponents)]
        do {
            guard let raw = call.getArray("workouts"), JSONSerialization.isValidJSONObject(raw) else {
                throw WatchMappingError.invalid("workouts must be an array of watch workouts")
            }
            let workouts = try decodeWatchWorkouts(JSONSerialization.data(withJSONObject: raw))
            guard workouts.count <= WorkoutScheduler.maxAllowedScheduledWorkoutCount else {
                throw WatchMappingError.invalid(
                    "\(workouts.count) workouts exceed the watch limit of \(WorkoutScheduler.maxAllowedScheduledWorkoutCount)")
            }
            plans = try workouts.map { w in
                (w.sessionId, WorkoutPlan(.custom(try makeCustomWorkout(w)), id: UUID()), try scheduleDate(w))
            }
        } catch WatchMappingError.invalid(let message) {
            return call.reject(message, "invalidWorkout")
        } catch {
            return call.reject("could not read the watch workouts: \(error.localizedDescription)", "invalidWorkout", error)
        }

        sends.run {
            let scheduler = WorkoutScheduler.shared
            guard WorkoutScheduler.isSupported else {
                return call.reject("this device cannot schedule watch workouts", "unsupported")
            }
            guard await scheduler.authorizationState == .authorized else {
                return call.reject("Plan Says Run is not allowed to schedule workouts", "notAuthorized")
            }
            await scheduler.removeAllWorkouts()
            let missing = await WorkoutSending(scheduler: scheduler).send(plans.map { ($0.plan, $0.date) })
            if !missing.isEmpty {
                NSLog("Plan Says Run: %d of %d workouts were not scheduled", missing.count, plans.count)
            }
            let sent = { (listed: Bool) in
                plans.filter { missing.contains($0.plan.id) != listed }
                    .map { ["sessionId": $0.sessionId, "planId": $0.plan.id.uuidString] as JSObject }
            }
            call.resolve([
                "scheduled": sent(true),
                "missing": sent(false)
            ])
        }
    }

    private func resolveStatus(_ call: CAPPluginCall, _ state: WorkoutScheduler.AuthorizationState) async {
        let authorization: String
        switch state {
        case .notDetermined: authorization = "notDetermined"
        case .denied: authorization = "denied"
        case .restricted: authorization = "restricted"
        case .authorized: authorization = "authorized"
        @unknown default:
            return call.reject("unknown workout scheduling permission state \(state.rawValue)", "notAuthorized")
        }
        var status: JSObject = ["supported": WorkoutScheduler.isSupported, "authorization": authorization]
        if let paired = await pairing.isPaired() { status["paired"] = paired }
        call.resolve(status)
    }
}
