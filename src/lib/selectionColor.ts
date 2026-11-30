import { PALETTE } from "../types";

/**
 * The colour of the i-th chosen group (subset or whole set) in selection
 * order. Every plot that shows the chosen groups uses it, so a selection has
 * one colour throughout: UpSet bars, summary, annotation, analysis plots,
 * genome overview and genome browser.
 */
export function selectionColor(i: number): string {
  return PALETTE[i % PALETTE.length];
}
