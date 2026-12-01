/**
 * Vägen till Bluetooth (BLE) för Reader BT och kvittoskrivaren: Web Bluetooth i webbläsaren, och i O-Tids app (ADR-0227)
 * den inbyggda modulen `BluetoothLe` ur `@capacitor-community/bluetooth-le`, som webbvyn når som
 * `window.Capacitor.Plugins.BluetoothLe`. Bryggan ges bakom samma gränssnitt som Web Bluetooth (`BluetoothLike`), så att
 * `ReaderBtController` och `BluetoothPrinter` är desamma och protokolltolkningen i `@o-tid/sportident` inte vet om vägen.
 * Bytes går oförändrade genom bryggan (modulen skickar dem som hex-text).
 */
import type { BluetoothCharacteristicLike, BluetoothDeviceLike, BluetoothLike } from "./reader-bt";

interface ListenerHandle { remove: () => Promise<void> | void }
type Target = { deviceId: string; service: string; characteristic: string };

/** Det vi använder av modulens egna (inbyggda) metoder; UUID:er som 128-bitars text med gemener, värden som hex-text. */
export interface BleBridgePlugin {
  initialize: (options: { androidNeverForLocation?: boolean }) => Promise<unknown>;
  requestDevice: (options: { namePrefix?: string; services?: string[]; optionalServices?: string[] }) => Promise<{ deviceId: string; name?: string }>;
  connect: (options: { deviceId: string; timeout?: number }) => Promise<unknown>;
  disconnect: (options: { deviceId: string }) => Promise<unknown>;
  startNotifications: (options: Target) => Promise<unknown>;
  stopNotifications: (options: Target) => Promise<unknown>;
  write: (options: Target & { value: string }) => Promise<unknown>;
  addListener: (event: string, listener: (data: { value?: string } | null | undefined) => void) => Promise<ListenerHandle> | ListenerHandle;
}

const REQUIRED = ["initialize", "requestDevice", "connect", "disconnect", "startNotifications", "stopNotifications", "write", "addListener"] as const;

/** Modulen om sidan körs i appen och den har metoderna som behövs; annars undefined. */
export function bleBridgePlugin(scope: unknown = typeof window === "undefined" ? undefined : window): BleBridgePlugin | undefined {
  const plugin = (scope as { Capacitor?: { Plugins?: Record<string, unknown> } } | undefined)?.Capacitor?.Plugins?.BluetoothLe as
    Record<string, unknown> | undefined;
  if (!plugin || REQUIRED.some(name => typeof plugin[name] !== "function")) return undefined;
  const bound: Record<string, unknown> = {};
  for (const name of REQUIRED) bound[name] = (plugin[name] as (...args: unknown[]) => unknown).bind(plugin);
  return bound as unknown as BleBridgePlugin;
}

/** Appens brygga om den finns (webbvyn i appen har ingen Web Bluetooth), annars webbläsarens, annars ingen. */
export function pickBluetooth(webBluetooth: BluetoothLike | undefined, plugin: BleBridgePlugin | undefined): BluetoothLike | undefined {
  if (plugin) return new BridgeBluetooth(plugin);
  return webBluetooth;
}

let cached: { api: BluetoothLike | undefined } | undefined;

/** Bluetooth för den här sidan (samma objekt varje gång, så att modulen initieras en gång). */
export function bluetoothApi(): BluetoothLike | undefined {
  if (typeof navigator === "undefined") return undefined;
  cached ??= { api: pickBluetooth((navigator as Navigator & { bluetooth?: BluetoothLike }).bluetooth, bleBridgePlugin()) };
  return cached.api;
}

/** Bytes till modulens hex-text och tillbaka (allt som inte är hex ignoreras, som i modulen). */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
export function hexToBytes(text: string): Uint8Array<ArrayBuffer> {
  const digits = text.replace(/[^0-9a-fA-F]/g, "");
  if (digits.length % 2 !== 0) throw new Error(`Udda antal hexsiffror från Bluetooth-modulen (${digits.length})`);
  const out = new Uint8Array(digits.length / 2);
  for (let index = 0; index < out.length; index++) out[index] = parseInt(digits.slice(index * 2, index * 2 + 2), 16);
  return out;
}

/** Modulens svar när användaren stänger väljaren eller inget hittades: samma namn som Web Bluetooth (`NotFoundError`). */
const CANCELLED = /cancel|no device found/i;

class BridgeBluetooth implements BluetoothLike {
  readonly #plugin: BleBridgePlugin;
  #ready: Promise<unknown> | undefined;

  constructor(plugin: BleBridgePlugin) { this.#plugin = plugin; }

  async requestDevice(options: Parameters<BluetoothLike["requestDevice"]>[0]): Promise<BluetoothDeviceLike> {
    // Android 12+: modulen frågar bara efter Bluetooth (manifestets `neverForLocation`); platsen frågas av spårningen.
    this.#ready ??= this.#plugin.initialize({ androidNeverForLocation: true }).catch((error: unknown) => { this.#ready = undefined; throw error; });
    await this.#ready;
    // Modulen tar ett filter. Ett filter (Reader BT: namnet) följer med; flera (kvittoskrivaren: tjänsten eller namnet) går inte
    // att ge som «eller», så väljaren visar då alla enheter. Övriga tjänster behöver inte anges i appen.
    const filter = options.filters.length === 1 ? options.filters[0] : undefined;
    let device;
    try {
      device = await this.#plugin.requestDevice({
        ...(filter?.namePrefix ? { namePrefix: filter.namePrefix } : {}),
        ...(filter?.services ? { services: filter.services.map(uuid => uuid.toLowerCase()) } : {})
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (CANCELLED.test(text)) { const cancelled = new Error(text); cancelled.name = "NotFoundError"; throw cancelled; }
      throw error;
    }
    return new BridgeDevice(this.#plugin, device.deviceId, device.name);
  }
}

class BridgeDevice extends EventTarget implements BluetoothDeviceLike {
  readonly name: string | undefined;
  readonly gatt: BridgeServer;
  constructor(plugin: BleBridgePlugin, deviceId: string, name: string | undefined) {
    super();
    this.name = name;
    this.gatt = new BridgeServer(plugin, deviceId, () => this.dispatchEvent(new Event("gattserverdisconnected")));
  }
}

/** Lyssnarna per nyckel, så att en ny anslutning inte ger dubbla händelser. */
class Listeners {
  readonly #handles = new Map<string, Promise<ListenerHandle> | ListenerHandle>();
  constructor(readonly plugin: BleBridgePlugin) {}
  async set(key: string, listener: (data: { value?: string } | null | undefined) => void): Promise<void> {
    await this.remove(key);
    const handle = this.plugin.addListener(key, listener);
    this.#handles.set(key, handle);
    await handle;
  }
  async remove(key: string): Promise<void> {
    const handle = this.#handles.get(key);
    this.#handles.delete(key);
    if (handle) await (await handle).remove();
  }
}

class BridgeServer {
  connected = false;
  readonly #plugin: BleBridgePlugin;
  readonly #deviceId: string;
  readonly #lost: () => void;
  readonly #listeners: Listeners;

  constructor(plugin: BleBridgePlugin, deviceId: string, lost: () => void) {
    this.#plugin = plugin; this.#deviceId = deviceId; this.#lost = lost; this.#listeners = new Listeners(plugin);
  }

  async connect(): Promise<BridgeServer> {
    await this.#listeners.set(`disconnected|${this.#deviceId}`, () => {
      if (!this.connected) return;
      this.connected = false;
      this.#lost();
    });
    await this.#plugin.connect({ deviceId: this.#deviceId, timeout: 15_000 });
    this.connected = true;
    return this;
  }

  disconnect(): void {
    this.connected = false;
    void this.#listeners.remove(`disconnected|${this.#deviceId}`)
      .then(() => this.#plugin.disconnect({ deviceId: this.#deviceId }))
      .catch((error: unknown) => console.warn("Bluetooth-enheten kunde inte kopplas från", error));
  }

  async getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<BluetoothCharacteristicLike> }> {
    const service = uuid.toLowerCase();
    return {
      getCharacteristic: async (characteristic: string) =>
        new BridgeCharacteristic(this.#plugin, this.#listeners, { deviceId: this.#deviceId, service, characteristic: characteristic.toLowerCase() })
    };
  }
}

class BridgeCharacteristic extends EventTarget implements BluetoothCharacteristicLike {
  value: DataView | null = null;
  readonly #plugin: BleBridgePlugin;
  readonly #listeners: Listeners;
  readonly #target: Target;

  constructor(plugin: BleBridgePlugin, listeners: Listeners, target: Target) {
    super();
    this.#plugin = plugin; this.#listeners = listeners; this.#target = target;
  }

  get #key(): string { return `notification|${this.#target.deviceId}|${this.#target.service}|${this.#target.characteristic}`; }

  async startNotifications(): Promise<unknown> {
    await this.#listeners.set(this.#key, data => {
      let bytes: Uint8Array<ArrayBuffer>;
      try { bytes = hexToBytes(data?.value ?? ""); }
      catch (error) { console.error("Bluetooth-modulen gav ett värde som inte gick att läsa", error); return; }
      this.value = new DataView(bytes.buffer);
      this.dispatchEvent(new Event("characteristicvaluechanged"));
    });
    return this.#plugin.startNotifications(this.#target);
  }

  async stopNotifications(): Promise<unknown> {
    await this.#listeners.remove(this.#key);
    return this.#plugin.stopNotifications(this.#target);
  }

  async writeValueWithResponse(data: Uint8Array<ArrayBuffer>): Promise<void> {
    await this.#plugin.write({ ...this.#target, value: bytesToHex(data) });
  }
}
