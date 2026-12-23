import HealthKit

// Plan Says Run's activity type for a Health workout; nil for a run. Every case not named here is
// `other`, so a type added in a later iOS is kept and never dropped.
func activityType(_ type: HKWorkoutActivityType) -> String? {
    switch type {
    case .running: nil
    case .walking, .wheelchairWalkPace: "walk"
    case .hiking: "hike"
    case .cycling, .handCycling: "cycle"
    case .swimming, .waterFitness: "swim"
    case .rowing: "row"
    case .elliptical: "elliptical"
    case .stairClimbing, .stairs, .stepTraining: "stairs"
    case .crossCountrySkiing: "crossCountrySki"
    case .downhillSkiing, .snowSports: "downhillSki"
    case .snowboarding: "snowboard"
    case .traditionalStrengthTraining, .functionalStrengthTraining, .coreTraining: "strength"
    case .highIntensityIntervalTraining, .crossTraining, .mixedCardio, .jumpRope, .kickboxing, .boxing: "hiit"
    case .yoga, .mindAndBody, .flexibility, .taiChi: "yoga"
    case .pilates, .barre: "pilates"
    case .cardioDance, .socialDance: "dance"
    case .climbing: "climbing"
    case .paddleSports, .sailing, .surfingSports: "paddle"
    case .soccer, .basketball, .americanFootball, .australianFootball, .rugby, .hockey, .handball, .lacrosse,
        .volleyball, .waterPolo, .baseball, .softball, .cricket: "teamSport"
    case .tennis, .badminton, .squash, .racquetball, .tableTennis, .pickleball: "racketSport"
    default: "other"
    }
}
