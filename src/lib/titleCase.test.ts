import { describe, expect, it } from "vitest";
import { titleCase } from "./titleCase";

describe("titleCase", () => {
  it("capitalises the main words and keeps short joining words lower case", () => {
    expect(titleCase("Regulatory elements")).toBe("Regulatory Elements");
    expect(titleCase("Variants and disease")).toBe("Variants and Disease");
    expect(titleCase("Added by URL")).toBe("Added by URL");
  });

  it("always capitalises the first word, the last word and the first word in brackets or after a colon", () => {
    expect(titleCase("a set of regions to look at")).toBe("A Set of Regions to Look At");
    expect(titleCase("SCREEN aggregate signal (all ENCODE experiments)")).toBe("SCREEN Aggregate Signal (All ENCODE Experiments)");
    expect(titleCase("scores: of each set")).toBe("Scores: Of Each Set");
  });

  it("leaves words with capitals or digits as written (acronyms, gene and cell-line names, versions)", () => {
    expect(titleCase("ENCODE cCRE registry (SCREEN)")).toBe("ENCODE cCRE Registry (SCREEN)");
    expect(titleCase("TF binding sites (JASPAR 2024, UCSC)")).toBe("TF Binding Sites (JASPAR 2024, UCSC)");
    expect(titleCase("ENCODE: K562")).toBe("ENCODE: K562");
    expect(titleCase("bigWig tracks")).toBe("bigWig Tracks");
  });

  it("capitalises each part of a hyphenated word and a possessive", () => {
    expect(titleCase("a browser-based framework")).toBe("A Browser-Based Framework");
    expect(titleCase("ENCODE signal, example data's cell lines")).toBe("ENCODE Signal, Example Data's Cell Lines");
  });

  it("is idempotent and keeps spacing", () => {
    const once = titleCase("Conservation (UCSC)");
    expect(once).toBe("Conservation (UCSC)");
    expect(titleCase(once)).toBe(once);
    expect(titleCase("")).toBe("");
  });
});
