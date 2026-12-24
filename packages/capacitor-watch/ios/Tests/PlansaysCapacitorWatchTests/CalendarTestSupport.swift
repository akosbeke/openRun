import Foundation
@testable import PlansaysCapacitorWatch

let budapest = TimeZone(identifier: "Europe/Budapest")!
let newYork = TimeZone(identifier: "America/New_York")!

func instant(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso)!
}

extension EventTimes {
    func moved(by seconds: TimeInterval) -> EventTimes {
        EventTimes(start: start.addingTimeInterval(seconds), end: end.addingTimeInterval(seconds), allDay: allDay)
    }
}

extension ExistingEvent {
    func with(
        itemId: String? = nil, url: URL?? = nil, title: String? = nil, notes: String?? = nil,
        times: EventTimes? = nil, isFree: Bool?? = nil
    ) -> ExistingEvent {
        ExistingEvent(
            itemId: itemId ?? self.itemId, url: url ?? self.url, title: title ?? self.title,
            notes: notes ?? self.notes, times: times ?? self.times, isFree: isFree ?? self.isFree)
    }

    func moved(by seconds: TimeInterval) -> ExistingEvent {
        with(times: times.moved(by: seconds))
    }
}
