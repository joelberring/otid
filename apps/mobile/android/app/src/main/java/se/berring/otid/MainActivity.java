package se.berring.otid;

import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;
import se.berring.otid.tracking.OTidTrackingPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Lokala pluginer registreras före super.onCreate (Capacitors anvisning för egen kod).
        registerPlugin(OTidTrackingPlugin.class);
        super.onCreate(savedInstanceState);
        // ADR-0227 tillägg 2026-12-01 (bygge 4: raden nertill hoppade vid svep på iPhone): ingen studs eller sträckning när sidan
        // dras förbi början eller slutet (Android 12+ sträcker annars hela webbvyn, också raden nertill). Inre rullbara ytor
        // är webbens egna och påverkas inte. Länkar med target="_blank" stannar redan i webbvyn här: Capacitor slår inte på
        // flera fönster, och samma värd laddas i appen (Bridge.launchIntent).
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
        }
    }
}
