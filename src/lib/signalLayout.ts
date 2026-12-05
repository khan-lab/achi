/**
 * The signal panel's default layout. Until the user changes a layout setting,
 * the layout follows the chosen regions: scale-regions for broad regions
 * (super-enhancers, genes), a reference point for narrow ones (peaks, TSSs).
 */
import type { ProfileMode, ProfileParams } from "@achi/core/signalMatrix";

export const SCALE_DEFAULTS = { upstream: 5000, downstream: 5000, body: 5000, binSize: 200 };
export const REF_DEFAULTS = { upstream: 2000, downstream: 2000, body: 5000, binSize: 50 };

/** Median region length (bp) above which scale-regions suits the regions better than a reference point. */
export const SCALE_ABOVE_BP = 3000;

/** The sizes that go with a layout. */
export function sizeDefaults(mode: ProfileMode): typeof SCALE_DEFAULTS {
  return mode === "scale" ? SCALE_DEFAULTS : REF_DEFAULTS;
}

/** The layout that suits regions of this median length; null before any region is chosen. */
export function layoutFor(medianLength: number): ProfileMode | null {
  if (!Number.isFinite(medianLength)) return null;
  return medianLength > SCALE_ABOVE_BP ? "scale" : "reference";
}

/** A layout with its default settings. */
export function layoutDefaults(mode: ProfileMode): ProfileParams {
  return { mode, referencePoint: "center", missingAsZero: false, ...sizeDefaults(mode) };
}

/**
 * The settings while the layout follows the regions: switched to the layout
 * that suits them, with its default sizes (as clicking its tab does), or the
 * same object when the layout already suits them or no regions are chosen.
 */
export function followRegions(params: ProfileParams, medianLength: number): ProfileParams {
  const mode = layoutFor(medianLength);
  return mode === null || mode === params.mode ? params : { ...params, mode, ...sizeDefaults(mode) };
}
