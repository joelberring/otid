package se.berring.otid.tracking

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Kontrollens område för pipet: mitt (WGS84) och radie i meter. Bara för pipet; webben bedömer stämplingen. */
data class MagnetArea(val latitude: Double, val longitude: Double, val radiusM: Double)

/** Ett utslag i passets magnetjournal. `signalled` = appen pep (positionen låg inom ett område). */
data class MagnetHitRow(val seq: Long, val t: Long, val magnitudeUt: Double, val baselineUt: Double, val signalled: Boolean) {
    fun toJson(): JSONObject = JSONObject().put("seq", seq).put("t", t).put("magnitudeUt", magnitudeUt)
        .put("baselineUt", baselineUt).put("signalled", signalled)

    companion object {
        fun fromJson(json: JSONObject) = MagnetHitRow(json.getLong("seq"), json.getLong("t"), json.getDouble("magnitudeUt"),
            json.getDouble("baselineUt"), json.getBoolean("signalled"))
    }
}

interface MagnetListener {
    fun onMagnetHit(sessionId: String?, hit: MagnetHitRow)
    fun onMagnetSamples(samples: JSONArray, baselineUt: Double?)
}

/**
 * Magnetstämpling (prov, ADR-0227 tillägg 2026-12-01): magnetometern läses cirka 50 gånger per sekund på en egen tråd medan
 * passet spåras (förgrundstjänsten håller processen vid liv och ett partiellt wake lock håller processorn vaken med låst
 * skärm). Rå värden (TYPE_MAGNETIC_FIELD_UNCALIBRATED när den finns), så att telefonens egen kalibrering inte flyttar fältet.
 * Utslagen skrivs till en egen journal per pass (fsync) innan de lämnas till webbvyn, och appen piper direkt om senaste
 * positionen ligger inom ett av kontrollernas områden. Utan pass (mätsidan) skrivs inget, och då piper mätsidan själv.
 */
object MagnetMonitor : SensorEventListener {
    private const val TAG = "OTidMagnet"
    private const val BATCH_MS = 200L
    /** Senaste positionen får vara högst så gammal och så osäker för att appen ska pipa (som webbens regel för stämpling). */
    private const val FIX_MAX_AGE_MS = 15_000L
    private const val FIX_MAX_ACCURACY_M = 20.0

    private val listeners = java.util.concurrent.CopyOnWriteArraySet<MagnetListener>()
    private var thread: HandlerThread? = null
    private var handler: Handler? = null
    private var manager: SensorManager? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var appContext: Context? = null
    private var detector: MagnetDetector? = null
    private var sessionId: String? = null
    private var areas: List<MagnetArea> = emptyList()
    private var sendSamples = false
    private var batch = JSONArray()
    private var batchStarted = 0L
    private lateinit var dir: File

    @Volatile
    var running: Boolean = false
        private set

    fun addListener(listener: MagnetListener) = listeners.add(listener)
    fun removeListener(listener: MagnetListener) = listeners.remove(listener)

    /** Startar läsningen. Ger givarens namn; kastar om telefonen saknar magnetometer. */
    @Synchronized
    fun start(context: Context, session: String?, thresholdUt: Double, newAreas: List<MagnetArea>, samples: Boolean, stopAtMs: Long?): String {
        stop()
        val app = context.applicationContext
        val sensors = app.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val sensor = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED)
            ?: sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)
            ?: throw IllegalStateException("Telefonen saknar magnetometer")
        dir = File(app.noBackupFilesDir, "otid-tracking").also { if (!it.isDirectory && !it.mkdirs()) throw IOException("Kunde inte skapa katalogen") }
        appContext = app
        detector = MagnetDetector(thresholdUt)
        sessionId = session
        areas = newAreas
        sendSamples = samples
        batch = JSONArray()
        batchStarted = 0L
        val worker = HandlerThread("otid-magnet").also { it.start() }
        thread = worker
        handler = Handler(worker.looper)
        manager = sensors
        if (session != null) {
            // Processorn vaken med låst skärm, men aldrig längre än passets maxtid.
            val power = app.getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "otid:magnet").also { lock ->
                val left = ((stopAtMs ?: 0L) - System.currentTimeMillis()).coerceIn(60_000L, TrackingRules.MAX_MS)
                lock.acquire(left)
            }
        }
        if (!sensors.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME, handler)) {
            stop()
            throw IllegalStateException("Magnetometern gick inte att starta")
        }
        running = true
        return sensor.name
    }

    @Synchronized
    fun updateAreas(newAreas: List<MagnetArea>) {
        areas = newAreas
    }

    @Synchronized
    fun stop() {
        manager?.unregisterListener(this)
        manager = null
        thread?.quitSafely()
        thread = null
        handler = null
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        detector = null
        sessionId = null
        running = false
    }

    /** Stoppar läsningen om den hör till passet (spårningen stoppades: maxtid, användaren eller systemet). */
    fun stopFor(session: String) {
        synchronized(this) { if (sessionId != session) return }
        stop()
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    override fun onSensorChanged(event: SensorEvent) {
        val (hit, flush, session, sampleBaseline) = synchronized(this) {
            val current = detector ?: return
            // Händelsens tid räknas om från tiden sedan start till telefonens klocka.
            val t = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - event.timestamp) / 1_000_000
            val x = event.values[0].toDouble()
            val y = event.values[1].toDouble()
            val z = event.values[2].toDouble()
            val found = current.step(t, x, y, z)
            var out: JSONArray? = null
            if (sendSamples) {
                if (batch.length() == 0) batchStarted = t
                batch.put(JSONArray().put(t).put(x).put(y).put(z))
                if (t - batchStarted >= BATCH_MS) { out = batch; batch = JSONArray() }
            }
            Quad(found, out, sessionId, current.baseline)
        }
        if (flush != null) listeners.forEach { it.onMagnetSamples(flush, sampleBaseline) }
        if (hit != null) record(session, hit)
    }

    private data class Quad(val hit: MagnetDetector.Hit?, val flush: JSONArray?, val session: String?, val baseline: Double?)

    private fun record(session: String?, hit: MagnetDetector.Hit) {
        val signalled = session != null && inArea(hit.t)
        try {
            val row = if (session != null) append(session, hit, signalled) else MagnetHitRow(0, hit.t, hit.magnitudeUt, hit.baselineUt, false)
            if (signalled) appContext?.let { context -> Handler(Looper.getMainLooper()).post {
                try { Signal.ok(context) } catch (e: Exception) { Log.w(TAG, "Pipet kunde inte ges", e) }
            } }
            listeners.forEach { it.onMagnetHit(session, row) }
        } catch (e: IOException) {
            // Utan journal finns inget säkert utslag att lämna; läsningen stoppas synligt (webben ser att den inte går).
            Log.e(TAG, "Utslaget kunde inte skrivas till journalen", e)
            stop()
        }
    }

    private fun inArea(t: Long): Boolean {
        val fix = TrackingStore.lastFix ?: return false
        val accuracy = fix.accuracyM ?: return false
        if (accuracy > FIX_MAX_ACCURACY_M || kotlin.math.abs(fix.receivedAt - t) > FIX_MAX_AGE_MS) return false
        val distance = FloatArray(1)
        return areas.any { area ->
            Location.distanceBetween(fix.latitude, fix.longitude, area.latitude, area.longitude, distance)
            distance[0] <= area.radiusM
        }
    }

    // Journalen för utslagen: en JSON-rad per utslag, synkad till disk. Få rader per pass, så den läses hel.
    private fun hitFile(session: String) = File(dir, TrackingStore.baseName(session) + ".magnet.jsonl")

    @Synchronized
    private fun append(session: String, hit: MagnetDetector.Hit, signalled: Boolean): MagnetHitRow {
        val row = MagnetHitRow(readHits(session).lastOrNull()?.seq?.plus(1) ?: 1L, hit.t, hit.magnitudeUt, hit.baselineUt, signalled)
        FileOutputStream(hitFile(session), true).use {
            it.write((row.toJson().toString() + "\n").toByteArray(Charsets.UTF_8))
            it.flush()
            it.fd.sync()
        }
        return row
    }

    @Synchronized
    fun readHits(session: String): List<MagnetHitRow> {
        if (!::dir.isInitialized) return emptyList()
        val file = hitFile(session)
        if (!file.exists()) return emptyList()
        return file.readLines(Charsets.UTF_8).filter { it.endsWith("}") }.map {
            try { MagnetHitRow.fromJson(JSONObject(it)) } catch (e: JSONException) { throw IOException("Magnetjournalen har en trasig rad", e) }
        }
    }

    @Synchronized
    fun purge(context: Context, session: String) {
        if (!::dir.isInitialized) dir = File(context.applicationContext.noBackupFilesDir, "otid-tracking")
        val file = hitFile(session)
        if (file.exists() && !file.delete()) throw IOException("Kunde inte ta bort magnetjournalen")
    }
}

/** Spårningens maxtid i appen (samma som `TRACKING_RULES.maxMs` i packages/domain): 2,5 timmar. */
object TrackingRules {
    const val MAX_MS = 150L * 60 * 1000
}
