import { describe, expect, it } from 'vitest'
import { clipOf, crc32 } from '../src/lib/stage/motion.ts'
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
})
