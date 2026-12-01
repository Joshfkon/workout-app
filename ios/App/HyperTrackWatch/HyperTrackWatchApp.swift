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
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { store.requestState() }
        }
    }
}
