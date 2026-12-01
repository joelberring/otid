import AudioToolbox
import AVFoundation
import CoreLocation
import CoreMotion
import Foundation

/// Kontrollens område för pipet: mitt (WGS84) och radie i meter. Bara för pipet; webben bedömer stämplingen.
struct MagnetArea {
    let latitude: Double
    let longitude: Double
    let radiusM: Double
}

/// Ett utslag i passets magnetjournal. `signalled` = appen pep (positionen låg inom ett område).
struct MagnetHitRow: Codable {
    let seq: Int64
    let t: Int64
    let magnitudeUt: Double
    let baselineUt: Double
    let signalled: Bool

    var dictionary: [String: Any] {
        ["seq": seq, "t": t, "magnitudeUt": magnitudeUt, "baselineUt": baselineUt, "signalled": signalled]
    }
}

protocol MagnetMonitorListener: AnyObject {
    func magnetDidHit(sessionId: String?, hit: MagnetHitRow)
    func magnetDidSample(_ samples: [[Double]], baselineUt: Double?)
}

/// Magnetstämpling (prov, ADR-0227 tillägg 2026-12-01): magnetometern (CMMotionManager, rå värden i µT) läses cirka 50
/// gånger per sekund medan passet spåras. Appen körs i bakgrunden tack vare platsens bakgrundsläge; om Core Motion då
/// fortsätter leverera med låst skärm är inte provat. Utslagen skrivs till passets magnetjournal innan de lämnas till
/// webbvyn, och appen piper direkt om senaste positionen ligger inom ett av kontrollernas områden. Används från huvudtråden.
final class MagnetMonitor {
    static let shared = MagnetMonitor()

    private static let batchMs: Int64 = 200
    /// Senaste positionen får vara högst så gammal och så osäker för att appen ska pipa (som webbens regel för stämpling).
    private static let fixMaxAgeMs: Int64 = 15_000
    private static let fixMaxAccuracyM = 20.0

    weak var listener: MagnetMonitorListener?
    private let motion = CMMotionManager()
    private let queue: OperationQueue = {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        queue.name = "se.berring.otid.magnet"
        return queue
    }()
    // Läses och skrivs bara på `queue` medan läsningen pågår.
    private var detector: MagnetDetector?
    private var sendSamples = false
    private var batch: [[Double]] = []
    private var batchStarted: Int64 = 0
    // Bara på huvudtråden.
    private(set) var sessionId: String?
    private var areas: [MagnetArea] = []
    private var player: AVAudioPlayer?

    var running: Bool { motion.isMagnetometerActive }

    /// Startar läsningen. Ger givarens namn; kastar om telefonen saknar magnetometer.
    func start(sessionId: String?, thresholdUt: Double, areas: [MagnetArea], samples: Bool) throws -> String {
        guard motion.isMagnetometerAvailable else { throw TrackingError("Telefonen saknar magnetometer") }
        stop()
        self.sessionId = sessionId
        self.areas = areas
        prepareSound()
        let detector = MagnetDetector(thresholdUt: thresholdUt)
        queue.addOperation {
            self.detector = detector
            self.sendSamples = samples
            self.batch = []
            self.batchStarted = 0
        }
        motion.magnetometerUpdateInterval = 0.02
        motion.startMagnetometerUpdates(to: queue) { [weak self] data, error in
            guard let self = self else { return }
            if let error = error {
                NSLog("OTidMagnet: magnetometern gav ett fel: %@", error.localizedDescription)
                return
            }
            guard let data = data else { return }
            self.handle(data)
        }
        return "CMMagnetometer"
    }

    func updateAreas(_ areas: [MagnetArea]) { self.areas = areas }

    func stop() {
        motion.stopMagnetometerUpdates()
        queue.addOperation { self.detector = nil; self.batch = [] }
        sessionId = nil
        areas = []
        player = nil
        // Ljudsessionen lämnas tillbaka så att annan musik återgår till vanlig volym.
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            NSLog("OTidMagnet: ljudsessionen kunde inte lämnas tillbaka: %@", error.localizedDescription)
        }
    }

    /// Stoppar läsningen om den hör till passet (spårningen stoppades: maxtid, användaren eller systemet).
    func stop(forSession id: String) {
        if sessionId == id { stop() }
    }

    // På `queue`. Tiden tas när provet kommer (systemets drifttid används inte).
    private func handle(_ data: CMMagnetometerData) {
        guard var detector = detector else { return }
        let t = TrackingEngine.nowMs()
        let field = data.magneticField
        let hit = detector.step(t: t, x: field.x, y: field.y, z: field.z)
        self.detector = detector
        if sendSamples {
            if batch.isEmpty { batchStarted = t }
            batch.append([Double(t), field.x, field.y, field.z])
            if t - batchStarted >= Self.batchMs {
                let out = batch
                batch = []
                let baseline = detector.baseline
                DispatchQueue.main.async { self.listener?.magnetDidSample(out, baselineUt: baseline) }
            }
        }
        if let hit = hit {
            DispatchQueue.main.async { self.record(hit) }
        }
    }

    // På huvudtråden: pipet först (om positionen ligger inom ett område), sedan journalen, sedan webbvyn.
    private func record(_ hit: MagnetDetector.Hit) {
        let session = sessionId
        let signalled = session != nil && inArea(hit.t)
        if signalled { beep() }
        guard let session = session else {
            listener?.magnetDidHit(sessionId: nil, hit: MagnetHitRow(seq: 0, t: hit.t, magnitudeUt: hit.magnitudeUt,
                                                                     baselineUt: hit.baselineUt, signalled: false))
            return
        }
        guard let store = TrackingEngine.shared.store else { return }
        let listener = self.listener
        store.queue.async {
            do {
                let row = try store.appendMagnetHit(session, t: hit.t, magnitudeUt: hit.magnitudeUt, baselineUt: hit.baselineUt,
                                                    signalled: signalled)
                DispatchQueue.main.async { listener?.magnetDidHit(sessionId: session, hit: row) }
            } catch {
                // Utan journal finns inget säkert utslag att lämna; läsningen stoppas synligt.
                NSLog("OTidMagnet: utslaget kunde inte skrivas: %@", error.localizedDescription)
                DispatchQueue.main.async { self.stop() }
            }
        }
    }

    private func inArea(_ t: Int64) -> Bool {
        guard let fix = TrackingEngine.shared.lastLocation else { return false }
        guard fix.location.horizontalAccuracy >= 0, fix.location.horizontalAccuracy <= Self.fixMaxAccuracyM,
              abs(fix.receivedAt - t) <= Self.fixMaxAgeMs else { return false }
        return areas.contains { area in
            fix.location.distance(from: CLLocation(latitude: area.latitude, longitude: area.longitude)) <= area.radiusM
        }
    }

    // Ljudet: en ljudsession för uppspelning som blandas med annat ljud, aktiverad när läsningen startar (appen syns).
    // Spelar också i tyst läge. Med låst skärm krävs troligen bakgrundsläget `audio` (inte påslaget, ägarens beslut);
    // går spelaren inte att starta används systemljudet och vibrationen (`TrackingSignal`).
    private func prepareSound() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, options: [.mixWithOthers])
            try session.setActive(true)
            let player = try AVAudioPlayer(data: TrackingSignal.beepWav())
            player.prepareToPlay()
            self.player = player
        } catch {
            NSLog("OTidMagnet: ljudsessionen kunde inte startas: %@", error.localizedDescription)
            player = nil
        }
    }

    private func beep() {
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        if let player = player {
            player.currentTime = 0
            if player.play() { return }
            NSLog("OTidMagnet: ljudet kunde inte spelas; systemljudet används")
        }
        do { try TrackingSignal.ok() } catch { NSLog("OTidMagnet: pipet kunde inte ges: %@", error.localizedDescription) }
    }
}
