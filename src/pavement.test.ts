import { describe, expect, it } from "vitest";
import { pavement, pavementWords } from "./pavement";
import type { Segment } from "./types";

const stretch = (id: number, condition: Segment["condition"], surface: string, miles: number, extra: Partial<Segment> = {}) =>
  ({ id, condition, surface, miles, areas: ["north"], lines: [], ...extra }) as unknown as Segment;

describe("pavement", () => {
  it("counts only normal stretches that are not dry, a freezing reading first", () => {
    const items = pavement(
      [
        stretch(1, "Normal", "Dry", 20),
        stretch(2, "Normal", "Damp", 12),
        stretch(3, "Normal", "Wet Near Freezing", 6),
        stretch(4, "Completely Covered", "Snow", 30),
        stretch(5, "Normal", "Damp", 9, { areas: ["south"] }),
        stretch(6, "Normal", "Damp", 10, { share: { north: 0.5 } }),
      ],
      "north",
    );
    expect(items).toEqual([
      { surface: "wet near freezing", miles: 6, icy: true },
      { surface: "damp", miles: 17, icy: false },
    ]);
    expect(pavementWords(items[0]!)).toBe("Wet near freezing on 6 mi");
  });

  it("says nothing for dry roads or under a mile", () => {
    expect(pavement([stretch(1, "Normal", "Dry", 20), stretch(2, "Normal", "Damp", 0.3)], "north")).toEqual([]);
  });

  it("takes a snow-covered reading as one worth a line on a card", () => {
    const items = pavement([stretch(1, "Normal", "Snow-covered", 4)], "north");
    expect(items).toEqual([{ surface: "snow-covered", miles: 4, icy: true }]);
  });
});
