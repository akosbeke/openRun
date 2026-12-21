import Foundation
import UIKit

// UIKit may call the share sheet's completion handler several times before the sheet is gone, so
// the call settles only once the sheet has closed, and only once
// Activities that save no file; every export is a file to keep, so a Copy must not count as shared
let exportExcludedActivities: [UIActivity.ActivityType] = [
    .copyToPasteboard, .print, .assignToContact, .addToReadingList
]

final class ShareOutcome {
    enum Result {
        case resolved(completed: Bool)
        case failed(Error)
    }

    // The shareFile answer; the app reads completed
    static func payload(completed: Bool) -> [String: Bool] { ["completed": completed] }

    private var error: Error?
    private var completed = false
    private var settled = false
    private var checking = false

    // The result to settle the call with, or nil while the sheet is still open or already settled.
    // An error is kept until the sheet closes, unless a later activity completed.
    func report(error: Error?, completed: Bool, sheetGone: Bool) -> Result? {
        guard !settled else { return nil }
        if completed {
            self.error = nil
            self.completed = true
        }
        if let error { self.error = error }
        guard sheetGone else { return nil }
        settled = true
        return self.error.map(Result.failed) ?? .resolved(completed: self.completed)
    }

    // Reports a handler call. UIKit's last call can come while the sheet is still up, so from then
    // on the sheet is checked until it is gone. Call on the main thread
    func settle(
        error: Error?, completed: Bool, sheetGone: @escaping () -> Bool, _ finish: @escaping (Result) -> Void
    ) {
        if let result = report(error: error, completed: completed, sheetGone: sheetGone()) {
            return finish(result)
        }
        guard !settled, !checking else { return }
        checking = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            self.checking = false
            self.settle(error: nil, completed: false, sheetGone: sheetGone, finish)
        }
    }
}
