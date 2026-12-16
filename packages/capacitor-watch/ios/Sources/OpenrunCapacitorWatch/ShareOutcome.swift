import Foundation

// UIKit may call the share sheet's completion handler several times before the sheet is gone, so
// the call settles only once the sheet has closed, and only once
final class ShareOutcome {
    enum Result {
        case resolved
        case failed(Error)
    }

    private var error: Error?
    private var settled = false

    // The result to settle the call with, or nil while the sheet is still open or already settled.
    // An error is kept until the sheet closes, unless a later activity completed.
    func report(error: Error?, completed: Bool, sheetGone: Bool) -> Result? {
        guard !settled else { return nil }
        if completed { self.error = nil }
        if let error { self.error = error }
        guard sheetGone else { return nil }
        settled = true
        return self.error.map(Result.failed) ?? .resolved
    }
}
