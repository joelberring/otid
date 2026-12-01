package se.berring.otid.tracking

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Magnetstämplingens detektering, rad för rad samma som förlagan `packages/domain/src/magnet-punch.ts` (`magnetStep`).
 * Ändras den ena ska den andra ändras lika; mätsidan i appen visar båda sida vid sida så att de kan jämföras.
 */
class MagnetDetector(private val thresholdUt: Double) {
    companion object {
        const val BASELINE_TAU_MS = 3000.0
        const val RISE_MS = 1500L
        const val REFRACTORY_MS = 3000L
        const val HOLD_MAX_MS = 5000L
    }

    data class Hit(val t: Long, val magnitudeUt: Double, val baselineUt: Double)

    var baseline: Double? = null
        private set
    private var lastT = 0L
    private var quietAt = 0L
    private var armed = true
    private var lastHitAt: Long? = null
    private var holdSince: Long? = null

    /** Ett prov in (tid i ms, fältet i µT); ger ett utslag om magneten kändes. */
    fun step(t: Long, x: Double, y: Double, z: Double): Hit? {
        val value = sqrt(x * x + y * y + z * z)
        if (!value.isFinite()) return null
        val base = baseline
        if (base == null) {
            baseline = value; lastT = t; quietAt = t; armed = true; lastHitAt = null; holdSince = null
            return null
        }
        if (t <= lastT) return null
        val dt = min(t - lastT, 1000L).toDouble()
        val deviation = abs(value - base)
        val quiet = deviation < thresholdUt / 4
        val near = deviation < thresholdUt / 2
        if (quiet) quietAt = t
        if (near) armed = true
        var hit: Hit? = null
        val previous = lastHitAt
        if (armed && deviation >= thresholdUt && t - quietAt <= RISE_MS && (previous == null || t - previous >= REFRACTORY_MS)) {
            hit = Hit(t, value, base)
            armed = false
            lastHitAt = t
        }
        if (near) {
            holdSince = null
            baseline = base + (value - base) * (1 - exp(-dt / BASELINE_TAU_MS))
        } else {
            val since = holdSince ?: t.also { holdSince = it }
            if (t - since >= HOLD_MAX_MS) {
                baseline = value; holdSince = null; quietAt = t; armed = true
            }
        }
        lastT = t
        return hit
    }
}
