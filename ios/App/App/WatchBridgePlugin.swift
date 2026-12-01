import Foundation
import Capacitor
import HealthKit
import WatchConnectivity

/// Native half of the Apple Watch bridge (JS: `lib/watch/watchBridge.ts`).
///
/// The phone is the source of truth. The web app pushes a JSON snapshot of the
/// active set with `sendState`; it goes to the watch as the WatchConnectivity
/// application context (latest-wins, delivered even if the watch app launches
/// later) and, when the watch app is open, as an immediate message too.
///
/// Commands from the watch (log set, next/previous, finish, request state)
/// arrive as JSON and are forwarded to JS as `watchMessage` events. Each one is
/// also PERSISTED (UserDefaults) until JS acknowledges it with `ackMessage`
/// after the workout page has handled it, so a set logged on the wrist while
/// the webview was unavailable survives a process kill or bridge reload; the
/// page reads the backlog with `getPendingMessages` when it starts listening.
/// JS validates and de-duplicates every message (`lib/watch/protocol.ts`).
///
/// Live heart rate from the watch's HealthKit workout session arrives under its
/// own `heartRate` key and goes to JS as `watchHeartRate` events: NOT
/// persisted or retained — a reading every few seconds is only worth showing
/// now. When the page first sends an active state for a workout, the watch
/// app is launched into its workout session (`startWatchApp`), so heart rate
/// flows without the lifter opening the watch app first.
@objc(WatchBridgePlugin)
public class WatchBridgePlugin: CAPPlugin, CAPBridgedPlugin, WCSessionDelegate {
    public let identifier = "WatchBridgePlugin"
    public let jsName = "WatchBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "sendState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPendingMessages", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ackMessage", returnType: CAPPluginReturnPromise),
    ]

    static let stateKey = "state"
    static let commandKey = "command"
    static let messageEvent = "watchMessage"
    static let heartRateKey = "heartRate"
    static let heartRateEvent = "watchHeartRate"
    static let pendingKey = "watchBridge.pendingCommands"
    /// Far more than a workout can produce; a cap so a broken page can't grow it forever.
    static let pendingLimit = 200

    private let healthStore = HKHealthStore()
    /// Workouts the watch app was already launched for in this process.
    private var launchedWatchFor = Set<String>()

    private var session: WCSession? {
        WCSession.isSupported() ? WCSession.default : nil
    }

    override public func load() {
        guard let session else { return }
        session.delegate = self
        session.activate()
    }

    @objc func sendState(_ call: CAPPluginCall) {
        guard let state = call.getObject("state") else {
            call.reject("state is required")
            return
        }
        guard let session, session.activationState == .activated,
              session.isPaired, session.isWatchAppInstalled else {
            // No watch, or the HyperTrack watch app isn't installed: nothing to do.
            call.resolve()
            return
        }
        do {
            // JSON bytes, not the dictionary: JS nulls become NSNull, which
            // isn't a property-list type and would make WatchConnectivity throw.
            launchWatchWorkoutIfNeeded(state)
            let data = try JSONSerialization.data(withJSONObject: state)
            try session.updateApplicationContext([Self.stateKey: data])
            if session.isReachable {
                session.sendMessage([Self.stateKey: data], replyHandler: nil, errorHandler: nil)
            }
            call.resolve()
        } catch {
            call.reject("Could not send state to the watch: \(error.localizedDescription)")
        }
    }

    /// The persisted backlog, oldest first, for the page to replay on start.
    @objc func getPendingMessages(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let messages = Self.loadPending().compactMap(Self.decode)
            call.resolve(["messages": messages])
        }
    }

    /// The page handled the message with this id (logged, or refused as stale):
    /// stop keeping it.
    @objc func ackMessage(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else {
            call.reject("id is required")
            return
        }
        DispatchQueue.main.async {
            let kept = Self.loadPending().filter { (Self.decode($0)?["id"] as? String) != id }
            UserDefaults.standard.set(kept, forKey: Self.pendingKey)
            call.resolve()
        }
    }

    /// Wake the watch app into its workout session the first time the page
    /// shows an active workout. The watch ignores it when a session is already
    /// running (e.g. after the phone app restarted mid-workout).
    private func launchWatchWorkoutIfNeeded(_ state: JSObject) {
        guard HKHealthStore.isHealthDataAvailable(),
              state["active"] as? Bool == true,
              let sessionId = state["sessionId"] as? String,
              !launchedWatchFor.contains(sessionId) else { return }
        launchedWatchFor.insert(sessionId)
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        healthStore.startWatchApp(with: configuration) { _, _ in
            // Best effort: the watch also starts its session when it next sees an active state.
        }
    }

    // MARK: - Inbound

    private static func loadPending() -> [Data] {
        UserDefaults.standard.array(forKey: pendingKey) as? [Data] ?? []
    }

    private static func decode(_ data: Data) -> JSObject? {
        guard let object = try? JSONSerialization.jsonObject(with: data),
              let dict = object as? [String: Any] else { return nil }
        return JSTypes.coerceDictionaryToJSObject(dict)
    }

    private func forward(_ payload: [String: Any]) {
        if let data = payload[Self.heartRateKey] as? Data {
            guard let message = Self.decode(data) else { return }
            DispatchQueue.main.async {
                self.notifyListeners(Self.heartRateEvent, data: ["message": message], retainUntilConsumed: false)
            }
            return
        }
        guard let data = payload[Self.commandKey] as? Data, let message = Self.decode(data) else { return }
        DispatchQueue.main.async {
            // Persist first: delivery to JS is best-effort until it acks.
            var pending = Self.loadPending()
            pending.append(data)
            UserDefaults.standard.set(Array(pending.suffix(Self.pendingLimit)), forKey: Self.pendingKey)
            self.notifyListeners(Self.messageEvent, data: ["message": message], retainUntilConsumed: true)
        }
    }

    public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        forward(message)
    }

    public func session(_ session: WCSession, didReceiveMessage message: [String: Any],
                        replyHandler: @escaping ([String: Any]) -> Void) {
        forward(message)
        replyHandler(["received": true])
    }

    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        forward(userInfo)
    }

    // MARK: - Session lifecycle

    public func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState,
                        error: Error?) {}

    public func sessionDidBecomeInactive(_ session: WCSession) {}

    public func sessionDidDeactivate(_ session: WCSession) {
        // Switching to another paired watch: reactivate for the new one.
        session.activate()
    }
}
