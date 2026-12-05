import { describe, expect, it } from "vitest";
import { applyPageFont, svgDimensions } from "./exportImage";

describe("svgDimensions", () => {
  it("reads the root width and height of an SVG string (as igv.js's toSVG writes it)", () => {
    expect(svgDimensions('<svg xmlns="http://www.w3.org/2000/svg" width="1037" height="812.5" viewBox="0 0 1037 812.5"><g/></svg>')).toEqual({ width: 1037, height: 812.5 });
    expect(svgDimensions('<?xml version="1.0"?><svg viewBox="0 0 300 150"></svg>')).toEqual({ width: 300, height: 150 });
  });
  it("returns null when neither is present", () => {
    expect(svgDimensions("<svg></svg>")).toBeNull();
    expect(svgDimensions("not svg")).toBeNull();
  });
});

describe("applyPageFont", () => {
  // A stand-in for the cloned <svg> root and for getComputedStyle (the tests run without a DOM).
  const root = (attrs: Record<string, string> = {}) => ({
    attrs,
    getAttribute: (k: string) => attrs[k] ?? null,
    setAttribute: (k: string, v: string) => void (attrs[k] = v),
  });
  const computed = (v: Record<string, string>) => ({ getPropertyValue: (p: string) => v[p] ?? "" });
  const page = computed({
    "font-family": '"Inter Tight", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    "font-size": "14px",
    "font-weight": "400",
    "font-style": "normal",
  });

  it("writes the page's font onto the root, so text without its own font keeps it outside the page", () => {
    const r = root();
    applyPageFont(r, page);
    expect(r.attrs).toEqual({
      "font-family": "'Inter Tight', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      "font-size": "14px",
      "font-weight": "400",
      "font-style": "normal",
    });
  });

  it("keeps a font the SVG sets on its root", () => {
    const r = root({ "font-family": "monospace", "font-size": "10" });
    applyPageFont(r, page);
    expect(r.attrs["font-family"]).toBe("monospace");
    expect(r.attrs["font-size"]).toBe("10");
    expect(r.attrs["font-weight"]).toBe("400");
  });

  it("skips properties the browser reports as empty", () => {
    const r = root();
    applyPageFont(r, computed({ "font-size": "12px" }));
    expect(r.attrs).toEqual({ "font-size": "12px" });
  });
});
