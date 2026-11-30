import { describe, expect, it } from "vitest";
import type { ProfileParams } from "@achi/core/signalMatrix";
import { REF_DEFAULTS, SCALE_DEFAULTS, followRegions, layoutDefaults, layoutFor } from "./signalLayout";

const ref: ProfileParams = { mode: "reference", referencePoint: "center", missingAsZero: false, ...REF_DEFAULTS };
const scale: ProfileParams = { mode: "scale", referencePoint: "center", missingAsZero: false, ...SCALE_DEFAULTS };

describe("layoutFor", () => {
  it("suits scale-regions to broad regions and a reference point to narrow ones", () => {
    expect(layoutFor(24_100)).toBe("scale"); // the example super-enhancers' median length
    expect(layoutFor(3001)).toBe("scale");
    expect(layoutFor(3000)).toBe("reference");
    expect(layoutFor(350)).toBe("reference");
  });
  it("has no answer before any region is chosen", () => {
    expect(layoutFor(Number.NaN)).toBeNull();
  });
});

describe("layoutDefaults", () => {
  it("gives each layout its default sizes", () => {
    expect(layoutDefaults("scale")).toEqual(scale);
    expect(layoutDefaults("reference")).toEqual(ref);
  });
});

describe("followRegions", () => {
  it("switches to scale-regions with its defaults once broad regions are chosen", () => {
    expect(followRegions(ref, 24_100)).toEqual(scale);
  });
  it("switches back to a reference point for narrow regions", () => {
    expect(followRegions(scale, 500)).toEqual(ref);
  });
  it("returns the same object when the layout already suits the regions", () => {
    expect(followRegions(scale, 24_100)).toBe(scale);
    const edited = { ...ref, upstream: 1000 };
    expect(followRegions(edited, 500)).toBe(edited);
  });
  it("leaves the layout alone while no regions are chosen", () => {
    expect(followRegions(ref, Number.NaN)).toBe(ref);
  });
  it("keeps the missing-data choice when it switches", () => {
    expect(followRegions({ ...ref, missingAsZero: true }, 24_100)).toEqual({ ...scale, missingAsZero: true });
  });
});
