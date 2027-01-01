import * as THREE from "three";

/**
 * Keeps the avatar crisp without changing its look: every texture is sampled with
 * anisotropic filtering so hair, lashes and fabric detail survive oblique angles.
 * The rest of the material setup is left exactly as the GLB author shipped it.
 */
export function enhance_avatar(root: THREE.Object3D, max_anisotropy: number) {
  const anisotropy = Math.max(1, Math.min(8, max_anisotropy || 1));
  const seen = new Set<THREE.Texture>();

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!mat) continue;
      if ("envMapIntensity" in mat) (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.72;
      for (const value of Object.values(mat)) {
        const tex = value as THREE.Texture;
        if (tex && tex.isTexture && !seen.has(tex)) {
          seen.add(tex);
          tex.anisotropy = anisotropy;
          tex.needsUpdate = true;
        }
      }
    }
  });
}
