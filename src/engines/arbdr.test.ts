import { describe, expect, test } from "bun:test";
import { gridBend } from "./arbdr.ts";

/** ArbDR's control grid (45 rows, 31 columns, x then y per node, -1..1) for a lattice turned by `degrees` in the 488 x 712 view. */
function lattice(degrees: number): Float32Array {
  const g = new Float32Array(45 * 31 * 2);
  const a = (degrees * Math.PI) / 180;
  for (let j = 0, i = 0; j < 45; j++) {
    for (let k = 0; k < 31; k++, i++) {
      // Work in view pixels, so the turn is the same along rows and columns.
      const x = (k / 30 - 0.5) * 400, y = (j / 44 - 0.5) * 600;
      g[2 * i] = ((x * Math.cos(a) - y * Math.sin(a) + 243.5) / 487) * 2 - 1;
      g[2 * i + 1] = ((x * Math.sin(a) + y * Math.cos(a) + 355.5) / 711) * 2 - 1;
    }
  }
  return g;
}

describe("gridBend", () => {
  test("is zero for a straight lattice", () => {
    expect(gridBend(lattice(0))).toBeCloseTo(0, 5);
  });
  test("measures a turned lattice by its angle", () => {
    expect(gridBend(lattice(4))).toBeCloseTo(4, 3);
  });
});
