// The table top: a square for up to four, a hexagon for five or six, an octagon for seven or eight.
// Always with one flat side toward you, so everyone has a side of their own.
export const TABLE_Y = 0.76;

function shape(sides, reach) {
  const normals = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return { x: Math.sin(a), z: Math.cos(a) };
  });
  // the side that (x, z) is nearest to, and how far out toward it the point lies
  const nearest = (x, z) => normals.reduce((best, n) => {
    const out = n.x * x + n.z * z;
    return out > best.out ? { n, out } : best;
  }, { n: normals[0], out: -Infinity });
  return Object.freeze({
    sides,
    reach, // from the middle to the middle of a side
    corner: reach / Math.cos(Math.PI / sides), // from the middle to a corner
    nearest,
    /** Is this point on the table, at least `margin` from the edge? */
    holds: (x, z, margin = 0) => nearest(x, z).out <= reach - margin,
    /** The point itself, or the last one on the way out to it that is `margin` from the edge. */
    keep(x, z, margin = 0) {
      const { out } = nearest(x, z), k = out > reach - margin ? (reach - margin) / out : 1;
      return { x: x * k, z: z * k };
    },
  });
}

export const TABLES = Object.freeze({ 4: shape(4, 0.65), 6: shape(6, 0.74), 8: shape(8, 0.8) });
export const tableFor = (seated) => TABLES[seated > 6 ? 8 : seated > 4 ? 6 : 4];
