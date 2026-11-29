import { describe, expect, it } from "vitest";
import { accountSectionFor } from "./account-sections";

describe("Mitt konto: gamla adresser till avsnitten (steg F4)", () => {
  it("leder ankare och besked till sitt avsnitt, men inte när ett avsnitt redan är valt", () => {
    expect(accountSectionFor("#konto-lantmateriet", new URLSearchParams())).toBe("kopplingar");
    expect(accountSectionFor("#konto-klubbar", new URLSearchParams())).toBe("klubbar");
    expect(accountSectionFor("", new URLSearchParams("google=kopplat"))).toBe("inloggning");
    expect(accountSectionFor("", new URLSearchParams("radera=annat-konto"))).toBe("ta-bort");
    expect(accountSectionFor("#konto-klubbar", new URLSearchParams("avsnitt=lagring"))).toBeUndefined();
    expect(accountSectionFor("", new URLSearchParams())).toBeUndefined();
  });
});
