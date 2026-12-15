import Foundation

let trackBucketSeconds: TimeInterval = 5

struct Bucket {
    let start: Date
    let value: Double
}

// t: moving seconds at the bucket's end; d: metres so far; hr: the bucket's average bpm.
struct TrackPoint: Equatable {
    let t: Double
    let d: Double
    let hr: Int?
}

// One point per 5 s bucket with distance or heart rate. Buckets wholly inside a pause are left
// out, and paused time is taken off t so the track runs on moving time.
func trackPoints(distance: [Bucket], heartRate: [Bucket], start: Date, pauses: [Pause]) -> [TrackPoint] {
    let metres = Dictionary(distance.map { ($0.start, $0.value) }, uniquingKeysWith: +)
    let bpm = Dictionary(heartRate.map { ($0.start, $0.value) }, uniquingKeysWith: { first, _ in first })
    var covered = 0.0
    var points: [TrackPoint] = []
    for bucketStart in Set(metres.keys).union(bpm.keys).sorted() {
        covered += metres[bucketStart] ?? 0
        let bucketEnd = bucketStart.addingTimeInterval(trackBucketSeconds)
        if pauses.contains(where: { $0.start <= bucketStart && bucketEnd <= $0.end }) { continue }
        points.append(TrackPoint(
            t: movingSeconds(start: start, end: bucketEnd, pauses: pauses),
            d: covered,
            hr: bpm[bucketStart].map { Int($0.rounded()) }))
    }
    return points
}

func movingSeconds(start: Date, end: Date, pauses: [Pause]) -> Double {
    let paused = pauses.reduce(0.0) { total, pause in
        total + max(0, min(end, pause.end).timeIntervalSince(max(start, pause.start)))
    }
    return end.timeIntervalSince(start) - paused
}

func birthDateString(_ components: DateComponents) -> String? {
    guard let year = components.year, let month = components.month, let day = components.day else { return nil }
    return String(format: "%04d-%02d-%02d", year, month, day)
}

// An ISO 8601 date and time as the plugin writes it, or as JavaScript's toISOString does.
func parseIsoDate(_ text: String) -> Date? {
    let formatter = ISO8601DateFormatter()
    if let date = formatter.date(from: text) { return date }
    formatter.formatOptions.insert(.withFractionalSeconds)
    return formatter.date(from: text)
}
