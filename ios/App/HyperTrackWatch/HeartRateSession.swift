import Foundation
import HealthKit

/// The watch's HealthKit workout session (traditional strength training) for
/// the phone's workout. While it runs the watch samples heart rate every few
/// seconds; each reading is handed to `onHeartRate` (streamed to the phone,
/// display-only). Ending it with `save` writes the workout to Apple Health,
/// which credits the Activity rings.
///
/// Started when the phone launches the watch app for a workout
/// (`HKHealthStore.startWatchApp`) or when the watch receives an active
/// workout state; ended when the phone reports that workout finished or
/// cancelled, or after the phone has had no workout on screen for a while.
@MainActor
final class HeartRateSession: NSObject, ObservableObject {
    @Published private(set) var heartRate: Int?
    @Published private(set) var isRunning = false
    /// The phone workout this session belongs to (nil until learned, when the phone launched us).
    private(set) var sessionId: String?

    /// (bpm, sample time) for each new reading.
    var onHeartRate: ((Int, Date) -> Void)?

    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var saveOnEnd = true
    private var starting = false
    private var lastSentAt: Date?
    private var idleEndTask: Task<Void, Never>?
    /// A new phone workout seen while the previous session was still ending.
    private var pendingStartSessionId: String?

    /// Phone workouts already ended here, so a redelivered old "active" state
    /// can't start a second Health workout for them.
    private var endedSessionIds: [String] {
        get { UserDefaults.standard.stringArray(forKey: "heartRate.endedSessionIds") ?? [] }
        set { UserDefaults.standard.set(Array(newValue.suffix(20)), forKey: "heartRate.endedSessionIds") }
    }
    private static let currentSessionKey = "heartRate.currentSessionId"

    /// Phone with no workout on screen for this long ends the session (saved),
    /// so a workout abandoned on the phone doesn't run the watch sensors forever.
    static let idleEndDelay: TimeInterval = 30 * 60
    /// Readings come every few seconds; don't send more often than this.
    static let minSendInterval: TimeInterval = 2

    static let heartRateUnit = HKUnit.count().unitDivided(by: .minute())

    // MARK: - Authorization

    private var shareTypes: Set<HKSampleType> { [HKObjectType.workoutType()] }
    private var readTypes: Set<HKObjectType> {
        [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned), HKObjectType.workoutType()]
    }

    private func authorize() async -> Bool {
        guard HKHealthStore.isHealthDataAvailable() else { return false }
        do {
            try await healthStore.requestAuthorization(toShare: shareTypes, read: readTypes)
        } catch {
            return false
        }
        // Read access is never revealed; saving a workout is the one we can check.
        return healthStore.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized
    }

    // MARK: - Phone state

    /// The phone shows an active workout.
    func phoneWorkoutActive(sessionId: String) {
        idleEndTask?.cancel()
        idleEndTask = nil
        if isRunning || starting {
            if self.sessionId == nil {
                adopt(sessionId)
            } else if self.sessionId != sessionId, !starting {
                // A different workout on the phone: close the old one, then start this one.
                pendingStartSessionId = sessionId
                end(save: true)
            }
            return
        }
        guard !endedSessionIds.contains(sessionId) else { return }
        Task { await start(sessionId: sessionId) }
    }

    /// The phone finished (or cancelled) a workout.
    func phoneWorkoutEnded(sessionId: String, discard: Bool) {
        var ended = endedSessionIds
        if !ended.contains(sessionId) { ended.append(sessionId) }
        endedSessionIds = ended
        guard isRunning, self.sessionId == nil || self.sessionId == sessionId else { return }
        end(save: !discard)
    }

    /// The phone has no workout on screen (finish sheet open, page left). Not
    /// an end: keep running, but stop after a long idle.
    func phoneWorkoutInactive() {
        guard isRunning, idleEndTask == nil else { return }
        idleEndTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.idleEndDelay * 1_000_000_000))
            guard !Task.isCancelled else { return }
            self?.end(save: true)
        }
    }

    // MARK: - Session lifecycle

    /// Start a session (`sessionId` nil when the phone launched us before sending its state).
    func start(sessionId: String?) async {
        guard !isRunning, !starting else {
            if let sessionId, self.sessionId == nil { adopt(sessionId) }
            return
        }
        starting = true
        defer { starting = false }
        guard await authorize() else { return }

        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        do {
            let session = try HKWorkoutSession(healthStore: healthStore, configuration: configuration)
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: healthStore, workoutConfiguration: configuration)
            session.delegate = self
            builder.delegate = self
            self.session = session
            self.builder = builder
            saveOnEnd = true
            adopt(sessionId)
            let startDate = Date()
            session.startActivity(with: startDate)
            try await builder.beginCollection(at: startDate)
            isRunning = true
        } catch {
            self.session = nil
            self.builder = nil
            isRunning = false
        }
    }

    /// watchOS relaunched us mid-workout (crash, update): pick the session back up.
    func recover() async {
        do {
            guard let session = try await healthStore.recoverActiveWorkoutSession() else { return }
            let builder = session.associatedWorkoutBuilder()
            session.delegate = self
            builder.delegate = self
            self.session = session
            self.builder = builder
            saveOnEnd = true
            sessionId = UserDefaults.standard.string(forKey: Self.currentSessionKey)
            isRunning = true
        } catch {}
    }

    func end(save: Bool) {
        idleEndTask?.cancel()
        idleEndTask = nil
        guard let session else { return }
        saveOnEnd = save
        // The builder is finished (or discarded) once the session reports .ended.
        session.end()
    }

    private func adopt(_ sessionId: String?) {
        self.sessionId = sessionId
        UserDefaults.standard.set(sessionId, forKey: Self.currentSessionKey)
    }

    private func finishBuilder(at date: Date) async {
        guard let builder else { return }
        do {
            try await builder.endCollection(at: date)
            if saveOnEnd {
                _ = try await builder.finishWorkout()
            } else {
                builder.discardWorkout()
            }
        } catch {
            builder.discardWorkout()
        }
        if let sessionId {
            var ended = endedSessionIds
            if !ended.contains(sessionId) { ended.append(sessionId) }
            endedSessionIds = ended
        }
        session = nil
        self.builder = nil
        isRunning = false
        heartRate = nil
        adopt(nil)
        if let next = pendingStartSessionId {
            pendingStartSessionId = nil
            if !endedSessionIds.contains(next) { await start(sessionId: next) }
        }
    }

    fileprivate func received(bpm: Double, at date: Date) {
        let rounded = Int(bpm.rounded())
        heartRate = rounded
        if let lastSentAt, date.timeIntervalSince(lastSentAt) < Self.minSendInterval { return }
        lastSentAt = date
        onHeartRate?(rounded, date)
    }
}

extension HeartRateSession: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
                                    from fromState: HKWorkoutSessionState, date: Date) {
        guard toState == .ended else { return }
        Task { @MainActor in await self.finishBuilder(at: date) }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in self.end(save: true) }
    }
}

extension HeartRateSession: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

    nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        let heartRateType = HKQuantityType(.heartRate)
        guard collectedTypes.contains(heartRateType),
              let statistics = workoutBuilder.statistics(for: heartRateType),
              let quantity = statistics.mostRecentQuantity() else { return }
        let bpm = quantity.doubleValue(for: HeartRateSession.heartRateUnit)
        let at = statistics.mostRecentQuantityDateInterval()?.end ?? Date()
        Task { @MainActor in self.received(bpm: bpm, at: at) }
    }
}
