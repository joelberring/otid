package se.berring.otid.tracking

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Bryggan `window.Capacitor.Plugins.OTidTracking` (ADR-0227 beslut 2). Metodnamn, fält och händelser följer
 * kontraktet exakt; ändras de krävs en ny appversion och ett tillägg i ADR-0227.
 */
@CapacitorPlugin(
    name = "OTidTracking",
    permissions = [
        Permission(alias = "fineLocation", strings = [Manifest.permission.ACCESS_FINE_LOCATION]),
        Permission(alias = "coarseLocation", strings = [Manifest.permission.ACCESS_COARSE_LOCATION]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])
    ]
)
class OTidTrackingPlugin : Plugin(), TrackingListener, MagnetListener {

    companion object {
        private const val FORMAT_VERSION = 1
        private const val MAX_READ = 2000
        private const val START_TIMEOUT_MS = 10_000L
        private const val TAG = "OTidTracking"
    }

    private val pendingStarts = ConcurrentHashMap<String, PluginCall>()
    private val main = Handler(Looper.getMainLooper())
    private lateinit var network: ExecutorService
    private var loadError: String? = null

    override fun load() {
        network = Executors.newSingleThreadExecutor()
        try {
            TrackingStore.init(context)
            TrackingStore.addListener(this)
            MagnetMonitor.addListener(this)
            // Har processen dött under ett lopp finns ingen tjänst: då stoppade systemet spårningen.
            val state = TrackingStore.state()
            if (state != null && state.active && !TrackingService.running) {
                TrackingStore.markStopped(state.sessionId, "system")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Journalen kunde inte öppnas", e)
            loadError = "Journalen kunde inte öppnas: ${e.message}"
        }
    }

    override fun handleOnDestroy() {
        TrackingStore.removeListener(this)
        MagnetMonitor.removeListener(this)
        // Mätsidans läsning (utan pass) slutar med appen; ett pass stoppar den själv när spårningen stoppas.
        val passActive = try {
            loadError == null && TrackingStore.state()?.active == true
        } catch (e: Exception) {
            Log.w(TAG, "Spårningens läge kunde inte läsas när appen stängdes", e)
            false
        }
        if (!passActive) MagnetMonitor.stop()
        network.shutdown()
    }

    // Alla metoder: fel blir avvisade anrop med begriplig text, aldrig tysta.
    private inline fun guarded(call: PluginCall, block: () -> Unit) {
        loadError?.let {
            call.reject(it)
            return
        }
        try {
            block()
        } catch (e: Exception) {
            Log.e(TAG, "${call.methodName} misslyckades", e)
            call.reject("${call.methodName} misslyckades: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    private fun requiredString(call: PluginCall, name: String): String? {
        val value = call.getString(name)
        if (value.isNullOrBlank()) {
            call.reject("$name saknas")
            return null
        }
        return value
    }

    private fun longOption(call: PluginCall, name: String): Long? = (call.data.opt(name) as? Number)?.toLong()

    private fun granted(permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    private fun stateText(state: PermissionState?): String = when (state) {
        PermissionState.GRANTED -> "granted"
        PermissionState.DENIED -> "denied"
        else -> "prompt"
    }

    private fun permissionResult(): JSObject {
        val fine = granted(Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = granted(Manifest.permission.ACCESS_COARSE_LOCATION)
        val location = if (fine || coarse) "granted" else stateText(getPermissionState("fineLocation"))
        val notifications = when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ->
                if (NotificationManagerCompat.from(context).areNotificationsEnabled()) "granted" else "denied"
            granted(Manifest.permission.POST_NOTIFICATIONS) -> "granted"
            else -> stateText(getPermissionState("notifications"))
        }
        return JSObject().put("location", location).put("precise", fine).put("notifications", notifications)
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) = guarded(call) {
        val aliases = mutableListOf<String>()
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) aliases += listOf("fineLocation", "coarseLocation")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !granted(Manifest.permission.POST_NOTIFICATIONS)) {
            aliases += "notifications"
        }
        if (aliases.isEmpty()) {
            call.resolve(permissionResult())
        } else {
            requestPermissionForAliases(aliases.toTypedArray(), call, "permissionCallback")
        }
    }

    @PermissionCallback
    private fun permissionCallback(call: PluginCall) = guarded(call) {
        call.resolve(permissionResult())
    }

    // Capacitor sätter detta i BridgeActivity.onResume och tar bort det i onStop.
    private fun appIsVisible(): Boolean = bridge.app.isActive

    @PluginMethod
    fun start(call: PluginCall) = guarded(call) {
        val sessionId = requiredString(call, "sessionId") ?: return@guarded
        val title = requiredString(call, "title") ?: return@guarded
        val text = call.getString("text") ?: run {
            call.reject("text saknas")
            return@guarded
        }
        val stopAtMs = longOption(call, "stopAtMs") ?: run {
            call.reject("stopAtMs saknas")
            return@guarded
        }
        if (stopAtMs <= System.currentTimeMillis()) return@guarded call.reject("Maxtiden har redan passerat")
        // Aldrig längre än 2,5 timmar från nu, vad webben än ber om (ägaren 2026-12-01).
        val stopAt = minOf(stopAtMs, System.currentTimeMillis() + TrackingRules.MAX_MS)
        if (!appIsVisible()) return@guarded call.reject("Appen måste synas när spårningen startas")
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            return@guarded call.reject("Appen har inte tillstånd till exakt plats")
        }
        val locationManager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        if (!LocationManagerCompat.isLocationEnabled(locationManager) ||
            !locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)
        ) {
            return@guarded call.reject("Platstjänsten är avstängd i telefonen")
        }
        val current = TrackingStore.state()
        if (current != null && current.active && TrackingService.running && current.sessionId != sessionId) {
            return@guarded call.reject("Spårning pågår redan för ett annat lopp")
        }
        if (pendingStarts.putIfAbsent(sessionId, call) != null) {
            return@guarded call.reject("Spårningen håller redan på att starta")
        }
        try {
            TrackingStore.saveState(SessionState(sessionId, stopAt, title, text, active = true, stoppedBy = null))
            val intent = Intent(context, TrackingService::class.java)
                .setAction(TrackingService.ACTION_START)
                .putExtra(TrackingService.EXTRA_SESSION_ID, sessionId)
            ContextCompat.startForegroundService(context, intent)
        } catch (e: Exception) {
            pendingStarts.remove(sessionId)
            TrackingStore.markStopped(sessionId, "system")
            throw e
        }
        main.postDelayed({
            pendingStarts.remove(sessionId)?.reject("Spårtjänsten startade inte inom 10 s")
        }, START_TIMEOUT_MS)
    }

    override fun onStartResult(sessionId: String, error: String?) {
        val call = pendingStarts.remove(sessionId) ?: return
        if (error != null) {
            call.reject(error)
            return
        }
        guarded(call) { call.resolve(JSObject().put("lastSeq", TrackingStore.lastSeq(sessionId))) }
    }

    @PluginMethod
    fun stop(call: PluginCall) = guarded(call) {
        val sessionId = requiredString(call, "sessionId") ?: return@guarded
        val state = TrackingStore.state()
        if (state != null && state.sessionId == sessionId && state.active) {
            // Läget sparas först, så att status() direkt visar stoppat; tjänsten stängs strax efter.
            TrackingStore.markStopped(sessionId, "user")
            TrackingService.requestStop("user")
        }
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) = guarded(call) {
        val state = TrackingStore.state()
        val result = JSObject()
            .put("formatVersion", FORMAT_VERSION)
            .put("tracking", state != null && state.active && TrackingService.running)
            .put("sessionId", state?.sessionId ?: JSONObject.NULL)
            .put("lastSeq", if (state == null) 0L else TrackingStore.lastSeq(state.sessionId))
            .put("stopAtMs", state?.stopAtMs ?: JSONObject.NULL)
            .put("stoppedBy", state?.stoppedBy ?: JSONObject.NULL)
        call.resolve(result)
    }

    @PluginMethod
    fun read(call: PluginCall) = guarded(call) {
        val sessionId = requiredString(call, "sessionId") ?: return@guarded
        val afterSeq = longOption(call, "afterSeq") ?: 0L
        val limit = (longOption(call, "limit") ?: MAX_READ.toLong()).coerceIn(0L, MAX_READ.toLong()).toInt()
        val (fixes, lastSeq) = TrackingStore.read(sessionId, afterSeq, limit)
        val array = JSArray()
        fixes.forEach { array.put(it.toJson()) }
        call.resolve(JSObject().put("fixes", array).put("lastSeq", lastSeq))
    }

    @PluginMethod
    fun purge(call: PluginCall) = guarded(call) {
        val sessionId = requiredString(call, "sessionId") ?: return@guarded
        val state = TrackingStore.state()
        if (state != null && state.sessionId == sessionId && state.active) {
            return@guarded call.reject("Spårningen pågår; stoppa den innan journalen tas bort")
        }
        TrackingStore.purge(sessionId)
        MagnetMonitor.purge(context, sessionId)
        call.resolve()
    }

    @PluginMethod
    fun post(call: PluginCall) = guarded(call) {
        val url = requiredString(call, "url") ?: return@guarded
        val body = call.getString("body") ?: return@guarded call.reject("body saknas (JSON som text)")
        val serverUrl = bridge.serverUrl ?: return@guarded call.reject("Appen saknar serveradress (server.url)")
        // Kontrollera adressen direkt, så att fel adress avvisas utan nätanrop.
        NativePost.resolve(serverUrl, url)
        network.execute {
            try {
                val result = NativePost.send(serverUrl, url, body)
                call.resolve(JSObject().put("status", result.status).put("body", result.body))
            } catch (e: Exception) {
                Log.w(TAG, "post misslyckades", e)
                call.reject(e.message ?: "Kunde inte nå servern")
            }
        }
    }

    @PluginMethod
    fun signal(call: PluginCall) = guarded(call) {
        val kind = call.getString("kind")
        if (kind != "ok") return@guarded call.reject("Okänd signal: $kind")
        main.post {
            try {
                Signal.ok(context)
                call.resolve()
            } catch (e: Exception) {
                Log.w(TAG, "signal misslyckades", e)
                call.reject("Signalen kunde inte ges: ${e.message}")
            }
        }
    }

    private fun areasOf(call: PluginCall): List<MagnetArea> {
        val array = call.getArray("areas") ?: JSArray()
        return (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            MagnetArea(item.getDouble("latitude"), item.getDouble("longitude"), item.getDouble("radiusM"))
        }
    }

    /**
     * Magnetstämpling (prov): `magnetStart({ sessionId?, thresholdUt, areas, samples })`. Med `sessionId` bara medan det passet
     * spåras; utan (mätsidan) bara när appen syns. Svar `{ sensor }`.
     */
    @PluginMethod
    fun magnetStart(call: PluginCall) = guarded(call) {
        val sessionId = call.getString("sessionId")?.takeIf { it.isNotBlank() }
        val threshold = (call.data.opt("thresholdUt") as? Number)?.toDouble() ?: return@guarded call.reject("thresholdUt saknas")
        if (threshold !in 50.0..2000.0) return@guarded call.reject("thresholdUt ska vara 50–2000 µT")
        val state = TrackingStore.state()
        if (sessionId != null && (state == null || state.sessionId != sessionId || !state.active || !TrackingService.running)) {
            return@guarded call.reject("Passet spåras inte; magnetometern startar bara under spårningen")
        }
        if (sessionId == null && !appIsVisible()) return@guarded call.reject("Appen måste synas")
        val sensor = MagnetMonitor.start(context, sessionId, threshold, areasOf(call), call.getBoolean("samples", false) == true,
            state?.stopAtMs)
        call.resolve(JSObject().put("sensor", sensor))
    }

    @PluginMethod
    fun magnetAreas(call: PluginCall) = guarded(call) {
        MagnetMonitor.updateAreas(areasOf(call))
        call.resolve()
    }

    @PluginMethod
    fun magnetStop(call: PluginCall) = guarded(call) {
        MagnetMonitor.stop()
        call.resolve()
    }

    @PluginMethod
    fun magnetRead(call: PluginCall) = guarded(call) {
        val sessionId = requiredString(call, "sessionId") ?: return@guarded
        val afterSeq = longOption(call, "afterSeq") ?: 0L
        val hits = MagnetMonitor.readHits(sessionId)
        val array = JSArray()
        hits.filter { it.seq > afterSeq }.forEach { array.put(it.toJson()) }
        call.resolve(JSObject().put("hits", array).put("lastSeq", hits.lastOrNull()?.seq ?: 0L))
    }

    override fun onMagnetHit(sessionId: String?, hit: MagnetHitRow) {
        notifyListeners("magnetHit", JSObject.fromJSONObject(hit.toJson()).put("sessionId", sessionId ?: JSONObject.NULL))
    }

    override fun onMagnetSamples(samples: org.json.JSONArray, baselineUt: Double?) {
        notifyListeners("magnetSamples", JSObject().put("samples", samples).put("baselineUt", baselineUt ?: JSONObject.NULL))
    }

    override fun onFix(fix: Fix) {
        notifyListeners("fix", JSObject.fromJSONObject(fix.toJson()))
    }

    override fun onStopped(sessionId: String, stoppedBy: String) {
        notifyListeners("stopped", JSObject().put("sessionId", sessionId).put("stoppedBy", stoppedBy))
    }
}
