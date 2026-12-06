/**
 * Ägaren 2026-12-06 («gör så att båda fungerar»): «Läs automatiskt när en enhet läggs på» (experimentell, inte provad med riktig
 * hårdvara), vid sidan av «Läs nästa enhet». Utan React och utan timer: sidan anropar `tick` ungefär en gång i sekunden.
 *
 * - Huvudstationen ställs i fjärrläge en gång och står kvar där mellan frågorna; den ställs tillbaka i direktläge när serien pausas
 *   eller stoppas (`stop`). Efter en behandlad enhet står den i direktläge (utläsningen ställer tillbaka den) och sätts i fjärrläge igen.
 * - En enhet räknas som lagd när samma serienummer svarar två frågor i rad; då körs samma flöde som knappen (`process`). Samma
 *   serienummer behandlas inte igen förrän en fråga varit utan enhet («Ta bort enheten»). Ett annat serienummer utan frånvaro emellan
 *   behandlas (serienummerskyddet före skrivningen gäller ändå).
 * - Efter ett läsfel väntar serien tills enheten tagits bort. NAK eller tystnad är «ingen enhet», inget fel; bara antalet räknas.
 */
export interface AutoSeriesDeps {
  /** Serienumret på enheten mot huvudstationen, eller null (NAK eller tystnad). */
  poll(): Promise<number | null>;
  /** Huvudstationen i fjärr- (sant) eller direktläge; ger sant när den svarade. */
  setRemote(remote: boolean): Promise<boolean>;
  /** Samma flöde som «Läs nästa enhet»; `read-error` när enheten inte gick att läsa. */
  process(serial: number): Promise<"processed" | "read-error">;
}

export type AutoTick = "paused" | "no-master" | "waiting" | "seen" | "processed" | "read-error" | "remove" | "removed";

export class AutoSeries {
  readonly #deps: AutoSeriesDeps;
  #remote = false;
  #candidate: number | undefined;
  #blocked: number | undefined;
  #errorWait = false;
  /** Frågor och svar utan enhet, för råloggen (inte varje fråga). */
  readonly stats = { polls: 0, absent: 0 };

  constructor(deps: AutoSeriesDeps) { this.#deps = deps; }

  /** Enheten som ska tas bort innan den behandlas igen, eller sant efter ett läsfel. */
  get waitingForRemoval(): number | boolean { return this.#blocked ?? this.#errorWait; }

  async tick(paused: boolean): Promise<AutoTick> {
    if (paused) { await this.#direct(); return "paused"; }
    if (!this.#remote) {
      if (!(await this.#deps.setRemote(true))) return "no-master";
      this.#remote = true;
    }
    const serial = await this.#deps.poll();
    this.stats.polls += 1;
    if (serial === null) {
      this.stats.absent += 1;
      this.#candidate = undefined;
      const removed = this.#blocked !== undefined || this.#errorWait;
      this.#blocked = undefined; this.#errorWait = false;
      return removed ? "removed" : "waiting";
    }
    if (this.#errorWait || this.#blocked === serial) return "remove";
    if (this.#candidate !== serial) { this.#candidate = serial; return "seen"; }
    this.#candidate = undefined;
    // Utläsningen ställer tillbaka huvudstationen i direktläge när den är klar.
    this.#remote = false;
    const result = await this.#deps.process(serial);
    if (result === "read-error") this.#errorWait = true; else this.#blocked = serial;
    return result;
  }

  /** «Läs nästa enhet» eller en skrivning har ställt huvudstationen i direktläge; nästa fråga sätter fjärrläge igen. */
  masterChanged(): void { this.#remote = false; }

  /** Serien pausas eller stoppas: huvudstationen tillbaka i direktläge (om den stod i fjärrläge). */
  async stop(): Promise<void> { await this.#direct(); this.#candidate = undefined; }

  async #direct(): Promise<void> {
    if (!this.#remote) return;
    this.#remote = false;
    await this.#deps.setRemote(false);
  }
}
