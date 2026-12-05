import { describe, expect, it } from "vitest";
import { PALETTE } from "../types";
import { selectionColor } from "./selectionColor";

describe("selectionColor", () => {
  it("gives the chosen groups the palette's colours in selection order, the same in every plot", () => {
    expect([0, 1, 2, 3].map(selectionColor)).toEqual(PALETTE.slice(0, 4));
  });
  it("starts the palette again after its last colour", () => {
    expect(selectionColor(PALETTE.length)).toBe(PALETTE[0]);
    expect(selectionColor(PALETTE.length + 2)).toBe(PALETTE[2]);
  });
});
