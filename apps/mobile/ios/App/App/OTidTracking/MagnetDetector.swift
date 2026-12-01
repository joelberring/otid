import Foundation

/// Magnetstämplingens detektering, rad för rad samma som förlagan `packages/domain/src/magnet-punch.ts` (`magnetStep`)
/// och `MagnetDetector.kt`. Ändras den ena ska de andra ändras lika; mätsidan i appen visar appens och webbens utslag sida
/// vid sida så att de kan jämföras.
struct MagnetDetector {
    static let baselineTauMs = 3000.0
    static let riseMs: Int64 = 1500
    static let refractoryMs: Int64 = 3000
    static let holdMaxMs: Int64 = 5000

    struct Hit {
        let t: Int64
        let magnitudeUt: Double
        let baselineUt: Double
    }

    let thresholdUt: Double
    private(set) var baseline: Double?
    private var lastT: Int64 = 0
    private var quietAt: Int64 = 0
    private var armed = true
    private var lastHitAt: Int64?
    private var holdSince: Int64?

    init(thresholdUt: Double) { self.thresholdUt = thresholdUt }

    /// Ett prov in (tid i ms, fältet i µT); ger ett utslag om magneten kändes.
    mutating func step(t: Int64, x: Double, y: Double, z: Double) -> Hit? {
        let value = (x * x + y * y + z * z).squareRoot()
        guard value.isFinite else { return nil }
        guard let base = baseline else {
            baseline = value; lastT = t; quietAt = t; armed = true; lastHitAt = nil; holdSince = nil
            return nil
        }
        guard t > lastT else { return nil }
        let dt = Double(min(t - lastT, 1000))
        let deviation = abs(value - base)
        let quiet = deviation < thresholdUt / 4
        let near = deviation < thresholdUt / 2
        if quiet { quietAt = t }
        if near { armed = true }
        var hit: Hit?
        if armed && deviation >= thresholdUt && t - quietAt <= Self.riseMs
            && (lastHitAt.map { t - $0 >= Self.refractoryMs } ?? true) {
            hit = Hit(t: t, magnitudeUt: value, baselineUt: base)
            armed = false
            lastHitAt = t
        }
        if near {
            holdSince = nil
            baseline = base + (value - base) * (1 - exp(-dt / Self.baselineTauMs))
        } else {
            let since = holdSince ?? t
            holdSince = since
            if t - since >= Self.holdMaxMs {
                baseline = value; holdSince = nil; quietAt = t; armed = true
            }
        }
        lastT = t
        return hit
    }
}
