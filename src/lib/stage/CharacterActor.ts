import * as THREE from 'three'

/**
 * Self-contained 3D character actor instance (Architecture Contract #1: CharacterActor).
 * Separates Motion -> Manual Pose Override (Phase 2) -> Constraints & 60Hz SpringBone Physics.
 */
export class CharacterActor {
  readonly rootGroup = new THREE.Group()
  readonly bodyRoot = new THREE.Group()
  readonly rig = new Map<string, THREE.Bone>()
  readonly faceMeshes: THREE.SkinnedMesh[] = []
  elapsedTime = 0
  private readonly ownedTextures = new Set<THREE.Texture>()

  constructor() {
    this.rootGroup.name = 'CharacterActor'
    this.bodyRoot.name = 'BodyRoot'
    this.rootGroup.add(this.bodyRoot)
  }

  registerTexture(texture: THREE.Texture): void {
    this.ownedTextures.add(texture)
  }

  /**
   * Frame pipeline:
   * 1. MotionPlayer.tick(dt)
   * 2. Phase 2 pose override hook
   * 3. Unity Constraints + 60Hz SpringBone Verlet solver
   */
  tick(dt: number): void {
    if (dt > 0) {
      this.elapsedTime += dt
    }
  }

  dispose(): void {
    this.rootGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const mat of materials) {
          mat?.dispose()
        }
      }
    })
    for (const tex of this.ownedTextures) {
      tex.dispose()
    }
    this.ownedTextures.clear()
    this.rig.clear()
    this.faceMeshes.length = 0
  }
}
