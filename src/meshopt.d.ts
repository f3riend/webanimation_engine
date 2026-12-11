/** three ships meshopt_simplifier without type declarations; only what modelPackage.ts uses. */
declare module "three/addons/libs/meshopt_simplifier.module.js" {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    simplify(
      indices: Uint32Array,
      vertexPositions: Float32Array,
      vertexPositionsStride: number,
      targetIndexCount: number,
      targetError: number,
      flags?: Array<"LockBorder" | "Sparse" | "ErrorAbsolute" | "Prune">,
    ): [Uint32Array, number];
  };
}
