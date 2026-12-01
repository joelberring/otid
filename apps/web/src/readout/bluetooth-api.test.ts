import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  READER_BT_ACK_CARD, READER_BT_CARD_DATA, READER_BT_COMMAND, READER_BT_EVENTS, READER_BT_NAME_PREFIX, READER_BT_SERVICE_CARDS,
  READER_BT_START_READOUT
} from "@o-tid/sportident";
import { bleBridgePlugin, bytesToHex, hexToBytes, pickBluetooth, type BleBridgePlugin } from "./bluetooth-api";
import { BluetoothPrinter, PRINTER_REQUEST, PRINTER_SERVICE, PRINTER_WRITE } from "./bluetooth-printer";
import { READER_BT_REQUEST, ReaderBtController, type BluetoothLike } from "./reader-bt";
import type { StationCallbacks, StationStatus } from "./station";

/** Riktiga notifieringar från Reader BT 1000298 (som i reader-bt.test.ts; ägaruppgifterna utbytta). */
const SI11_9150186 = [
  "01a1f400013101000003112d01ea9e8b000f130000020600e8c950020001020080224c0200050a0048b1900200060a0048b190020007290028c5560200072b00487e5a020007310030b766020007320070b86b0200073300d8e26f020007520040607b0200075700405a7c0200073b007034810200073900300f820200073d00b035860200073e00e027870200074f00a002880200075400d83a8b0200075b0000528d0200076400183c90020c195701100000000c0b1b0c0b01393135303138363b546573746b6c7562623b3b3b3b0000000000000000000000000000000000000000000000000000000000000000000000000000000000",
  "01a1430002000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"
];

type Listener = (data: { value?: string } | null | undefined) => void;

/** Som `BluetoothLe` i appen: hex-text in och ut, lyssnare per nyckel, `disconnected|id` och `notification|id|tjänst|egenskap`. */
class FakePlugin implements BleBridgePlugin {
  readonly calls: string[] = [];
  readonly writes: { characteristic: string; value: string }[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  cancel = false;
  initialize = vi.fn(async (options: { androidNeverForLocation?: boolean }) => { void options; this.calls.push("initialize"); });
  requestDevice = vi.fn(async (options: { namePrefix?: string; services?: string[] }) => {
    this.calls.push(`request ${options.namePrefix ?? options.services?.join(",")}`);
    if (this.cancel) throw new Error("requestDevice cancelled.");
    return { deviceId: "AA:BB", name: "Reader BT 1000298" };
  });
  connect = vi.fn(async ({ deviceId }: { deviceId: string }) => { this.calls.push(`connect ${deviceId}`); });
  disconnect = vi.fn(async ({ deviceId }: { deviceId: string }) => { this.calls.push(`disconnect ${deviceId}`); });
  startNotifications = vi.fn(async ({ characteristic }: { characteristic: string }) => { this.calls.push(`notify ${characteristic}`); });
  stopNotifications = vi.fn(async () => undefined);
  write = vi.fn(async ({ characteristic, value }: { characteristic: string; value: string }) => { this.writes.push({ characteristic, value }); });
  addListener = (event: string, listener: Listener) => {
    const set = this.listeners.get(event) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(event, set);
    return { remove: () => { set.delete(listener); } };
  };
  emit(event: string, data: { value?: string } | null) { for (const listener of this.listeners.get(event) ?? []) listener(data); }
  count(event: string) { return this.listeners.get(event)?.size ?? 0; }
}

const notification = (characteristic: string) => `notification|AA:BB|${READER_BT_SERVICE_CARDS}|${characteristic}`;

function callbacks() {
  const statuses: StationStatus[] = [];
  const spies = {
    onStatus: vi.fn((status: StationStatus) => { statuses.push(status); }),
    onCardInserted: vi.fn(), onCardRead: vi.fn(), onReadFailed: vi.fn(), onUnsupportedCard: vi.fn(), onLog: vi.fn()
  } satisfies StationCallbacks;
  return { spies, statuses };
}

describe("valet mellan Web Bluetooth och appens brygga", () => {
  const web = { requestDevice: vi.fn() } as unknown as BluetoothLike;

  it("webbläsaren: Web Bluetooth, i appen: bryggan, annars ingen", () => {
    expect(pickBluetooth(web, undefined)).toBe(web);
    const viaApp = pickBluetooth(undefined, new FakePlugin());
    expect(viaApp).toBeDefined();
    expect(viaApp).not.toBe(web);
    expect(pickBluetooth(web, new FakePlugin())).not.toBe(web);
    expect(pickBluetooth(undefined, undefined)).toBeUndefined();
  });

  it("bryggan räknas bara när modulen finns med alla metoder", () => {
    const plugin = new FakePlugin();
    const full = { Capacitor: { Plugins: { BluetoothLe: plugin } } };
    expect(bleBridgePlugin(full)).toBeDefined();
    expect(bleBridgePlugin({ Capacitor: { Plugins: { BluetoothLe: { ...plugin, write: undefined } } } })).toBeUndefined();
    expect(bleBridgePlugin({ Capacitor: { Plugins: {} } })).toBeUndefined();
    expect(bleBridgePlugin(undefined)).toBeUndefined();
  });

  it("hex fram och tillbaka utan ändrade bytes", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    expect(hexToBytes(bytesToHex(bytes))).toEqual(bytes);
    expect(Array.from(hexToBytes("0f 01 01 00 01"))).toEqual([0x0f, 0x01, 0x01, 0x00, 0x01]);
    expect(() => hexToBytes("abc")).toThrow(/Udda/);
  });
});

describe("Reader BT genom appens brygga", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("samma avläsning som Web Bluetooth: avläsningsläget, brickan med oförändrade råramar och kvittensen", async () => {
    const plugin = new FakePlugin();
    const bluetooth = pickBluetooth(undefined, plugin)!;
    const device = await bluetooth.requestDevice(READER_BT_REQUEST);
    expect(plugin.initialize).toHaveBeenCalledWith({ androidNeverForLocation: true });
    expect(plugin.calls).toContain(`request ${READER_BT_NAME_PREFIX}`);
    expect(device.name).toBe("Reader BT 1000298");

    const { spies, statuses } = callbacks();
    await expect(new ReaderBtController(device, spies, { lostMessage: "borta" }).start()).resolves.toBe(true);
    expect(plugin.writes).toEqual([{ characteristic: READER_BT_COMMAND, value: bytesToHex(READER_BT_START_READOUT) }]);
    expect(statuses.at(-1)).toEqual({ kind: "ready", serialNumber: 1_000_298, link: "bluetooth" });

    plugin.emit(notification(READER_BT_EVENTS), { value: "01110700ea9e8b00010500" });
    expect(spies.onCardInserted).toHaveBeenCalledWith(9_150_186);
    // Modulen på iOS kan ge hex med mellanslag; det ska inte spela roll.
    plugin.emit(notification(READER_BT_CARD_DATA), { value: SI11_9150186[0]!.replace(/(..)/g, "$1 ") });
    plugin.emit(notification(READER_BT_CARD_DATA), { value: SI11_9150186[1]! });
    await vi.runAllTimersAsync();
    expect(plugin.writes.at(-1)).toEqual({ characteristic: READER_BT_CARD_DATA, value: bytesToHex(READER_BT_ACK_CARD) });
    const [card, frames] = spies.onCardRead.mock.calls[0] as Parameters<StationCallbacks["onCardRead"]>;
    expect(card).toMatchObject({ cardType: "SI11", cardNumber: 9_150_186 });
    expect(frames.map(bytesToHex)).toEqual(SI11_9150186);
  });

  it("stängd väljare blir NotFoundError som i webbläsaren", async () => {
    const plugin = new FakePlugin();
    plugin.cancel = true;
    await expect(pickBluetooth(undefined, plugin)!.requestDevice(READER_BT_REQUEST)).rejects.toMatchObject({ name: "NotFoundError" });
  });

  it("bruten förbindelse ansluter igen utan dubbla lyssnare", async () => {
    const plugin = new FakePlugin();
    const device = await pickBluetooth(undefined, plugin)!.requestDevice(READER_BT_REQUEST);
    const { spies, statuses } = callbacks();
    await new ReaderBtController(device, spies, { lostMessage: "borta", reconnectDelaysMs: [10] }).start();
    plugin.emit("disconnected|AA:BB", null);
    expect(statuses.at(-1)).toEqual({ kind: "connecting" });
    await vi.runAllTimersAsync();
    expect(statuses.at(-1)).toMatchObject({ kind: "ready" });
    expect(plugin.connect).toHaveBeenCalledTimes(2);
    expect(plugin.count(notification(READER_BT_CARD_DATA))).toBe(1);
    expect(plugin.count("disconnected|AA:BB")).toBe(1);
  });

  it("kvittoskrivaren går genom samma brygga", async () => {
    const plugin = new FakePlugin();
    const printer = await BluetoothPrinter.request(pickBluetooth(undefined, plugin)!);
    // Två filter (tjänsten eller namnet) går inte att ge modulen: väljaren visar alla enheter.
    expect(PRINTER_REQUEST.filters).toHaveLength(2);
    expect(plugin.requestDevice).toHaveBeenCalledWith({});
    await printer.print(Uint8Array.from({ length: 150 }, (_, index) => index % 256));
    expect(plugin.writes.map(item => [item.characteristic, item.value.length / 2])).toEqual([[PRINTER_WRITE, 100], [PRINTER_WRITE, 50]]);
    expect(PRINTER_SERVICE).toBe(PRINTER_SERVICE.toLowerCase());
  });
});
