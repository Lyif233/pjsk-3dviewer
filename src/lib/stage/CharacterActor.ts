import * as THREE from 'three'
import { disposeObjectGroup } from './assembly'
import { MotionPlayer, type ClipPair, type Rig } from './motion'
import type { Costume3dPhysics } from './physics'

export type PoseOverrideHook = (actor: CharacterActor) => void

export interface CharacterActorInit {
  geometryKey: string
  rootGroup: THREE.Group
  bodyRoot: THREE.Object3D
  bodyScene: THREE.Object3D
  accessoryScene: THREE.Object3D | null
  rig: Rig
  faceMeshes: THREE.Mesh[]
  physics: Costume3dPhysics | null
  introClips: ClipPair | null
  loopClips: ClipPair | null
}

/**
 * Self-contained 3D character actor instance (Architecture Contract #1: CharacterActor).
 * Strictly separates:
 *   1. Motion layer (`MotionPlayer.tick(dt)`)
 *   2. Manual Pose / BlendShape Override layer (`poseOverrideHook`, reserved for Phase 2)
 *   3. Physics post-processing layer (`Unity Constraints` -> `60Hz SpringBone Verlet`)
 */
export class CharacterActor {
  readonly geometryKey: string
  readonly rootGroup: THREE.Group
  readonly bodyRoot: THREE.Object3D
  readonly bodyScene: THREE.Object3D
  readonly accessoryScene: THREE.Object3D | null
  readonly rig: Rig
  readonly faceMeshes: THREE.Mesh[]
  readonly motionPlayer = new MotionPlayer()
  readonly physics: Costume3dPhysics | null
  poseOverrideHook: PoseOverrideHook | null = null
  frozenPhysicsHook: PoseOverrideHook | null = null
  physicsFrozen = false
  readonly windVector = new THREE.Vector3()
  private readonly ownedTextures = new Set<THREE.Texture>()

  constructor(init: CharacterActorInit) {
    this.geometryKey = init.geometryKey
    this.rootGroup = init.rootGroup
    this.bodyRoot = init.bodyRoot
    this.bodyScene = init.bodyScene
    this.accessoryScene = init.accessoryScene
    this.rig = init.rig
    this.faceMeshes = init.faceMeshes
    this.physics = init.physics
    this.motionPlayer.attach(init.rig, init.faceMeshes, init.introClips, init.loopClips)
  }

  registerTexture(texture: THREE.Texture): void {
    this.ownedTextures.add(texture)
  }

  setOutlines(visible: boolean): void {
    this.rootGroup.traverse((obj) => {
      if (obj.userData.isOutline) {
        obj.visible = visible
      }
    })
  }

  resetPhysics(): void {
    this.physics?.reset(this.rootGroup)
  }

  settlePhysics(steps = 24): void {
    if (this.physicsFrozen) {
      this.physics?.applyConstraints(this.rootGroup)
      this.frozenPhysicsHook?.(this)
      return
    }
    this.physics?.settle(this.rootGroup, steps, this.windVector)
  }

  scrubTo(phase: 'intro' | 'loop' | 'rest', targetTime: number): void {
    this.motionPlayer.scrubTo(phase, targetTime)
    this.poseOverrideHook?.(this)
    this.settlePhysics(24)
  }

  stepFrames(deltaFrames: number): void {
    this.motionPlayer.stepFrames(deltaFrames)
    this.poseOverrideHook?.(this)
    this.settlePhysics(24)
  }

  tick(dt: number, playing: boolean): void {
    if (playing) {
      this.motionPlayer.tick(dt)
    } else {
      this.motionPlayer.applyCurrentSample()
    }
    this.poseOverrideHook?.(this)
    this.physics?.applyConstraints(this.rootGroup)
    if (this.physicsFrozen) {
      this.frozenPhysicsHook?.(this)
    } else {
      this.physics?.stepSprings(this.rootGroup, dt, this.windVector)
    }
  }

  dispose(): void {
    disposeObjectGroup(this.rootGroup)
    for (const tex of this.ownedTextures) {
      tex.dispose()
    }
    this.ownedTextures.clear()
  }
}
