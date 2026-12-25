import XCTest
@testable import PlansaysCapacitorWatch

private actor Steps {
    private(set) var all: [String] = []
    func add(_ step: String) { all.append(step) }
}

final class OneAtATimeTests: XCTestCase {
    func testStartsAnOperationOnlyWhenTheOneBeforeHasEnded() async {
        let steps = Steps()
        let queue = OneAtATime()
        queue.run {
            await steps.add("send starts")
            try? await Task.sleep(for: .milliseconds(100))
            await steps.add("send ends")
        }
        let cleared = expectation(description: "cleared")
        queue.run {
            await steps.add("clear")
            cleared.fulfill()
        }
        await fulfillment(of: [cleared], timeout: 5)
        let all = await steps.all
        XCTAssertEqual(all, ["send starts", "send ends", "clear"])
    }
}
