import HealthKit
import SwiftUI
import WatchKit

/// Receives the phone's `HKHealthStore.startWatchApp` launch (start the
/// workout session before the phone's state arrives) and watchOS's request to
/// recover a session that was running when the app was relaunched.
final class WatchAppDelegate: NSObject, WKApplicationDelegate {
    @MainActor static let heartRate = HeartRateSession()

    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in await Self.heartRate.start(sessionId: nil) }
    }

    func handleActiveWorkoutRecovery() {
        Task { @MainActor in await Self.heartRate.recover() }
    }
}

@main
struct HyperTrackWatchApp: App {
    @WKApplicationDelegateAdaptor(WatchAppDelegate.self) private var appDelegate
    @StateObject private var store = WorkoutStore(heartRate: WatchAppDelegate.heartRate)
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(store)
                .environmentObject(store.heartRate)
                #if DEBUG
                .task { store.applyScreenshotDemoIfRequested() }
                #endif
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { store.requestState() }
        }
    }
}

#if DEBUG
/// App Store screenshots: `-ScreenshotDemo` (a set in progress) or
/// `-ScreenshotRest` (the rest timer) fills the store with a sample workout,
/// so the simulator shows the real screens without a paired phone. Debug
/// builds only; release builds never read these arguments.
extension WorkoutStore {
    func applyScreenshotDemoIfRequested() {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("-ScreenshotDemo") || args.contains("-ScreenshotRest") else { return }
        var state = WatchWorkoutState(v: watchProtocolVersion, active: true)
        state.sessionId = "demo-session"
        state.blockId = "demo-block"
        state.exerciseName = "Lat Pulldown"
        state.exerciseNumber = 1
        state.exerciseCount = 6
        state.canLog = true
        state.setNumber = 2
        state.targetSets = 3
        state.weight = 47.5
        state.weightStep = 2.5
        state.unit = "kg"
        state.reps = 10
        state.repsStep = 1
        state.repsLabel = "reps"
        state.targetRir = 2
        state.canPrev = false
        state.canNext = true
        state.defaultRestSeconds = 120
        if args.contains("-ScreenshotRest") {
            state.rest = WatchRestState(endsAt: (Date().timeIntervalSince1970 + 95) * 1000, totalSeconds: 120)
        }
        apply(state, live: false)
    }
}
#endif
