/**
 * Compute slope gradient map from heightmap using finite differences.
 * Encodes gradient direction and magnitude into an RGBA texture.
 *
 * R = gradient X direction, packed [-1,1] → [0,255]
 * G = gradient Z direction, packed [-1,1] → [0,255]
 * B = gradient magnitude (0=flat, 255=steep)
 * A = 255
 */
export function computeSlopeMap(
  heights: Float32Array,
  gridSize: number,
  slopeScale: number = 8.0
): Uint8Array {
  const data = new Uint8Array(gridSize * gridSize * 4);

  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      const idx = z * gridSize + x;

      // Finite difference gradient with boundary handling
      let dhdx: number;
      if (x === 0) {
        dhdx = heights[idx + 1] - heights[idx]; // forward
      } else if (x === gridSize - 1) {
        dhdx = heights[idx] - heights[idx - 1]; // backward
      } else {
        dhdx = (heights[idx + 1] - heights[idx - 1]) / 2; // central
      }

      let dhdz: number;
      if (z === 0) {
        dhdz = heights[(z + 1) * gridSize + x] - heights[idx]; // forward
      } else if (z === gridSize - 1) {
        dhdz = heights[idx] - heights[(z - 1) * gridSize + x]; // backward
      } else {
        dhdz =
          (heights[(z + 1) * gridSize + x] -
            heights[(z - 1) * gridSize + x]) /
          2; // central
      }

      // Gradient magnitude
      const magnitude = Math.sqrt(dhdx * dhdx + dhdz * dhdz);

      // Normalize direction to unit vector (zero if flat)
      let nx = 0;
      let nz = 0;
      if (magnitude > 1e-6) {
        nx = dhdx / magnitude;
        nz = dhdz / magnitude;
      }

      // Encode into RGBA
      const pixIdx = idx * 4;
      data[pixIdx] = Math.round((nx * 0.5 + 0.5) * 255); // R: direction X
      data[pixIdx + 1] = Math.round((nz * 0.5 + 0.5) * 255); // G: direction Z
      data[pixIdx + 2] = Math.min(
        255,
        Math.round(magnitude * slopeScale * 255)
      ); // B: magnitude
      data[pixIdx + 3] = 255; // A
    }
  }

  return data;
}
