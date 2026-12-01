import Capacitor
import UIKit
import WebKit

/// Webbvyn med den egna modulen OTidTracking registrerad (Capacitors väg för lokala pluginer).
class OTidBridgeViewController: CAPBridgeViewController {
    /// Webbvyns `uiDelegate` är svag; länkhanteraren hålls här.
    private var links: OTidLinkDelegate?

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(OTidTrackingPlugin())
        guard let webView = webView, let server = bridge?.config.serverURL else { return }
        // ADR-0227 tillägg 2026-12-01 (bygge 4: raden nertill hoppade vid svep): sidan studsar inte. Capacitor sätter redan
        // `bounces = false`; här också `alwaysBounce…`, så att ingen sida får studsa även när den är kortare än skärmen. Webben
        // stänger dessutom av studsen med `overscroll-behavior: none` i appen. Inre rullbara ytor är egna och påverkas inte.
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.alwaysBounceHorizontal = false
        // Länkar med target="_blank" och window.open till O-Tid öppnades i Safari (Capacitors createWebViewWith). Nu i appen.
        let links = OTidLinkDelegate(original: webView.uiDelegate, server: server)
        self.links = links
        webView.uiDelegate = links
    }
}

/// Öppnar nya fönster (target="_blank", window.open) till samma server i appens egen webbvy i stället för i Safari. Andra
/// adresser och alla andra anrop går vidare till Capacitors hanterare (som öppnar externa adresser i telefonens webbläsare).
final class OTidLinkDelegate: NSObject, WKUIDelegate {
    /// Capacitors `WebViewDelegationHandler`, som bryggan håller kvar.
    private weak var original: WKUIDelegate?
    private let server: URL

    init(original: WKUIDelegate?, server: URL) {
        self.original = original
        self.server = server
        super.init()
    }

    /// Samma regel som `isInAppUrl` i `apps/web/src/lib/app-links.ts`: http(s) med samma schema, värd och port som servern.
    static func isInApp(_ url: URL, server: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
              scheme == server.scheme?.lowercased(),
              let host = url.host?.lowercased(), host == server.host?.lowercased() else { return false }
        return port(of: url) == port(of: server)
    }

    private static func port(of url: URL) -> Int? {
        if let port = url.port { return port }
        switch url.scheme?.lowercased() {
        case "https": return 443
        case "http": return 80
        default: return nil
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, Self.isInApp(url, server: server) {
            // Ingen ny flik i appen: samma webbvy. Tillbaka med sidans egna vägar (Byt funktion, ‹ Mitt O-Tid, flikraden).
            webView.load(navigationAction.request)
            return nil
        }
        return original?.webView?(webView, createWebViewWith: configuration, for: navigationAction, windowFeatures: windowFeatures)
    }

    // Allt annat (alert, confirm, prompt, fil- och kamerafrågor) går oförändrat till Capacitors hanterare.
    override func responds(to aSelector: Selector!) -> Bool {
        if super.responds(to: aSelector) { return true }
        return original?.responds(to: aSelector) ?? false
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if let original = original, original.responds(to: aSelector) { return original }
        return super.forwardingTarget(for: aSelector)
    }
}
