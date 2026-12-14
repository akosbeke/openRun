import XCTest

final class SeederTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testSeedsAndClears() {
        Seeder.clear()
        Seeder.run("outdoorRun")
        Seeder.run("deleteLast")
        Seeder.clear()
    }
}
