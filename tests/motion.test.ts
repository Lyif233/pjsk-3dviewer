import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bindClip, clipOf, crc32, MotionPlayer, rigOf } from '../src/lib/stage/motion.ts'
import type { Costume3dClip } from '../src/types/costume3d.ts'

describe('Motion CRC-32 and curve evaluation', () => {
  it('computes standard unsigned IEEE 802.3 CRC-32', () => {
    expect(crc32('123456789')).toBe(0xcbf43926)
    expect(crc32('Position/Hips/Spine')).toBeGreaterThan(0)
  })

  it('evaluates constant, dense, and streamed cubic curves accurately', () => {
    const doc: Costume3dClip = {
      format: 'clip',
      version: 2,
      name: 'test_clip',
      sample_rate: 60,
      start_time: 0,
      stop_time: 2,
      loop: false,
      events: [],
      curves: [
        {
          kind: 'constant',
          value: 0.75,
          path: crc32('Hips'),
          attribute: 1,
          class_id: 4,
          script: null,
          custom_type: 0,
          component: 0,
        },
        {
          kind: 'dense',
          begin_time: 0,
          sample_rate: 2,
          samples: [0, 10, 20],
          path: crc32('Hips'),
          attribute: 1,
          class_id: 4,
          script: null,
          custom_type: 0,
          component: 1,
        },
        {
          kind: 'streamed',
          segments: [
            [0, 0, 0, 4, 1],
            [1, 0, 0, -2, 5],
          ],
          path: crc32('Hips'),
          attribute: 1,
          class_id: 4,
          script: null,
          custom_type: 0,
          component: 2,
        },
      ],
    }

    const parsed = clipOf(doc)
    expect(parsed.transforms).toHaveLength(1)
    const [evalX, evalY, evalZ] = parsed.transforms[0].evaluate
    expect(evalX(0.5)).toBeCloseTo(0.75)
    expect(evalY(0.25)).toBeCloseTo(5)
    expect(evalZ(0.5)).toBeCloseTo(3)
    expect(evalZ(1.5)).toBeCloseTo(4)
  })

  it('supports scrubTo clamping, 60fps stepFrames, playbackRate, and loopCurrentPhase', () => {
    const bodyRoot = new THREE.Group()
    const hip = new THREE.Object3D()
    hip.name = 'Hip'
    bodyRoot.add(hip)
    const rig = rigOf(bodyRoot)

    const introDoc: Costume3dClip = {
      format: 'clip',
      version: 1,
      name: 'intro',
      sample_rate: 60,
      start_time: 0,
      stop_time: 1.0,
      loop: false,
      events: [],
      curves: [
        {
          path: crc32('Hip'),
          attribute: 1,
          class_id: 4,
          script: null,
          custom_type: 0,
          component: 1,
          kind: 'dense',
          begin_time: 0,
          sample_rate: 1,
          samples: [0, 1],
        },
      ],
    }

    const loopDoc: Costume3dClip = {
      ...introDoc,
      name: 'loop',
      stop_time: 2.0,
    }

    const player = new MotionPlayer()
    player.attach(
      rig,
      [],
      { body: bindClip(clipOf(introDoc), rig, []), face: null },
      { body: bindClip(clipOf(loopDoc), rig, []), face: null },
    )

    player.scrubTo('intro', 0.5)
    expect(player.phase).toBe('intro')
    expect(player.time).toBeCloseTo(0.5)
    expect(hip.position.y).toBeCloseTo(0.5)

    // Clamps out-of-range scrub times
    player.scrubTo('intro', 5.0)
    expect(player.time).toBeCloseTo(1.0)
    player.scrubTo('intro', -1.0)
    expect(player.time).toBe(0)

    // Step +1 frame (1/60s)
    player.stepFrames(1)
    expect(player.time).toBeCloseTo(1 / 60, 5)
    player.stepFrames(-1)
    expect(player.time).toBeCloseTo(0, 5)

    // loopCurrentPhase keeps intro looping instead of advancing to loop
    player.loopCurrentPhase = true
    player.playbackRate = 2
    player.tick(0.6) // 1.2s -> wraps to 0.2s in intro
    expect(player.phase).toBe('intro')
    expect(player.time).toBeCloseTo(0.2, 5)
  })
})
