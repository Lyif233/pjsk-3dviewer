import * as THREE from 'three'
import type { CharacterActor } from '@/lib/stage/CharacterActor'
import { isLookChannel } from './blendshapes'
import {
  computeHeadNeckFollowQuaternions,
  computeLookAtCameraGaze,
  gazeToBlendShapeWeights,
} from './gaze'
import { isPhysicsBoneName } from './skeleton'
import { createDefaultStudioState, type StudioState } from './types'

const scratchHeadPos = new THREE.Vector3()
const scratchHeadQuat = new THREE.Quaternion()
const scratchCamPos = new THREE.Vector3()

/**
 * Runtime pose/expression/gaze coordinator mounted to `CharacterActor.poseOverrideHook`.
 * Executes strictly after MotionPlayer and before Unity Constraints / SpringBone Verlet.
 */
export class StudioPoseController {
  private state: StudioState = createDefaultStudioState()

  setState(next: StudioState): void {
    this.state = next
  }

  getState(): StudioState {
    return this.state
  }

  /**
   * Applies Phase 2 pose overrides (2a bones -> 2b gaze head/neck follow -> 2c expression -> 2d BS_look).
   */
  apply(actor: CharacterActor, camera: THREE.Camera | null): void {
    const { expression, pose } = this.state

    // 2a. Apply humanoid manual bone overrides (skip EX_* here; handled in frozen-physics stage)
    for (const [boneName, override] of Object.entries(pose.boneOverrides)) {
      if (isPhysicsBoneName(boneName)) continue
      const node = actor.rig.byName.get(boneName) ?? actor.rootGroup.getObjectByName(boneName)
      if (!node) continue
      node.quaternion.set(
        override.quaternion[0],
        override.quaternion[1],
        override.quaternion[2],
        override.quaternion[3],
      )
      if (boneName === 'Hip' && override.position) {
        node.position.set(override.position[0], override.position[1], override.position[2])
      }
    }

    // Resolve gaze (yaw, pitch)
    let gazeYaw = 0
    let gazePitch = 0
    if (expression.gazeMode === 'manual') {
      gazeYaw = expression.gazeYaw
      gazePitch = expression.gazePitch
    } else if (expression.gazeMode === 'camera' && camera) {
      const head = actor.rig.byName.get('Head') ?? actor.rootGroup.getObjectByName('Head')
      if (head) {
        actor.rootGroup.updateMatrixWorld(true)
        head.getWorldPosition(scratchHeadPos)
        head.getWorldQuaternion(scratchHeadQuat)
        camera.getWorldPosition(scratchCamPos)
        const gaze = computeLookAtCameraGaze(scratchHeadPos, scratchHeadQuat, scratchCamPos)
        gazeYaw = gaze.yaw
        gazePitch = gaze.pitch
      }
    }

    // 2b. Overlay Neck / Head gaze-follow quaternions
    if (expression.gazeMode !== 'off' && expression.headFollowWeight > 0) {
      const { neckDelta, headDelta } = computeHeadNeckFollowQuaternions(
        gazeYaw,
        gazePitch,
        expression.headFollowWeight,
      )
      const neck = actor.rig.byName.get('Neck') ?? actor.rootGroup.getObjectByName('Neck')
      const head = actor.rig.byName.get('Head') ?? actor.rootGroup.getObjectByName('Head')
      if (neck) neck.quaternion.multiply(neckDelta)
      if (head) head.quaternion.multiply(headDelta)
    }

    // 2c. Apply facial BlendShape overrides (never touches BS_look.*)
    const exprKeys = Object.keys(expression.overrides)
    if (exprKeys.length > 0) {
      for (const mesh of actor.faceMeshes) {
        const dict = mesh.morphTargetDictionary
        const influences = mesh.morphTargetInfluences
        if (!dict || !influences) continue
        for (const ch of exprKeys) {
          if (isLookChannel(ch)) continue
          const idx = dict[ch]
          if (idx !== undefined && idx < influences.length) {
            influences[idx] = expression.overrides[ch]
          }
        }
      }
    }

    // 2d. Apply BS_look.* weights when gaze tracking is active
    if (expression.gazeMode !== 'off') {
      const lookWeights = gazeToBlendShapeWeights(gazeYaw, gazePitch)
      for (const mesh of actor.faceMeshes) {
        const dict = mesh.morphTargetDictionary
        const influences = mesh.morphTargetInfluences
        if (!dict || !influences) continue
        for (const [ch, weight] of Object.entries(lookWeights)) {
          const idx = dict[ch]
          if (idx !== undefined && idx < influences.length) {
            influences[idx] = weight
          }
        }
      }
    }
  }

  /**
   * Applied after Unity Constraints when `physicsFrozen === true`:
   * locks spring bones to the captured freeze baseline, then overlays manual `EX_*` Gizmo edits.
   */
  applyFrozenPhysics(actor: CharacterActor): void {
    const { pose } = this.state
    if (!pose.physicsFrozen) return

    for (const [boneName, q] of Object.entries(pose.frozenSpringBaseline)) {
      const node = actor.rootGroup.getObjectByName(boneName)
      if (node) {
        node.quaternion.set(q[0], q[1], q[2], q[3])
      }
    }

    for (const [boneName, override] of Object.entries(pose.boneOverrides)) {
      if (!isPhysicsBoneName(boneName)) continue
      const node = actor.rootGroup.getObjectByName(boneName)
      if (node) {
        node.quaternion.set(
          override.quaternion[0],
          override.quaternion[1],
          override.quaternion[2],
          override.quaternion[3],
        )
      }
    }
  }

  /**
   * Captures the live local quaternions of all spring bones at the moment "Freeze Physics" is turned on.
   */
  static captureSpringBaseline(
    actor: CharacterActor,
  ): Record<string, [number, number, number, number]> {
    const baseline: Record<string, [number, number, number, number]> = {}
    if (actor.physics) {
      for (const node of actor.physics.getSpringBoneNodes()) {
        baseline[node.name] = [
          node.quaternion.x,
          node.quaternion.y,
          node.quaternion.z,
          node.quaternion.w,
        ]
      }
    }
    actor.rootGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh && isPhysicsBoneName(obj.name) && !(obj.name in baseline)) {
        baseline[obj.name] = [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w]
      }
    })
    return baseline
  }
}
