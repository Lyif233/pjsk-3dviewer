import { describe, expect, it } from 'vitest'
import {
  cascadeSelectCharacter,
  cascadeSelectCostume,
  parseSelectionFromSearch,
  resolveLook,
  selectionToSearchParams,
} from '../src/lib/look/look.ts'
import type { Costume3dCatalog, Costume3dVariant } from '../src/types/costume3d.ts'

const MOCK_CATALOG: Costume3dCatalog = {
  format: 'costume-role',
  version: 1,
  role: {
    characterId: 1,
    unit: 'light_sound',
    figure: 'ladies',
    breastSize: 'm',
    skin: { default: '#fff5e8', shadow1: '#f4b6cd' },
    defaultBody: 2,
    defaultHead: 1,
    defaultHair: 201,
  },
  parts: [
    {
      costume3dId: 201,
      slot: 'hair',
      costumeNumber: 0,
      colorId: 1,
      name: '默认发型',
      model: { asset: 'face/default' },
    },
    {
      costume3dId: 202,
      slot: 'hair',
      costumeNumber: 10,
      colorId: 1,
      name: '限定长发',
      model: { asset: 'face/long_hair' },
    },
    {
      costume3dId: 203,
      slot: 'hair',
      costumeNumber: 11,
      colorId: 1,
      name: '双马尾',
      model: { asset: 'face/twintail' },
    },
    {
      costume3dId: 301,
      slot: 'head',
      costumeNumber: 10,
      colorId: 1,
      name: '贝雷帽',
      headType: 'head_only',
      model: { asset: 'head/beret', attach: 'a01' },
    },
    {
      costume3dId: 302,
      slot: 'head',
      costumeNumber: 12,
      colorId: 1,
      name: '连帽兜帽',
      headType: 'head_and_hair',
      model: { asset: 'face/full_hood' },
    },
  ],
  notAvailable: [[301, 203]],
  defaultHairs: { '301': 202 },
}

const MOCK_VARIANT: Costume3dVariant = {
  role: 'costume/role/1-light_sound',
  characterId: 1,
  unit: 'light_sound',
  colorId: 1,
  body: 1001,
  head: 0,
  hair: 201,
  alternativeHeads: [],
  models: {
    body: { asset: 'body/school_rock' },
    face: 'face/default',
  },
}

describe('LookState resolution & cascade rules', () => {
  it('auto-applies defaultHairs when head accessory is manually chosen without manual hair', () => {
    const resolved = resolveLook(MOCK_VARIANT, MOCK_CATALOG, { hair: null, head: 301 })
    expect(resolved.head?.costume3dId).toBe(301)
    expect(resolved.hair?.costume3dId).toBe(202)
    expect(resolved.face).toBe('face/long_hair')
  })

  it('auto-falls back with notice when manual head and hair conflict in notAvailable', () => {
    const resolved = resolveLook(MOCK_VARIANT, MOCK_CATALOG, { hair: 203, head: 301 })
    expect(resolved.hairReplaced?.costume3dId).toBe(203)
    expect(resolved.hair?.costume3dId).toBe(202)
    expect(resolved.notice).toContain('冲突')
  })

  it('replaces face and hides separate hair when head_and_hair full-head item is worn', () => {
    const resolved = resolveLook(MOCK_VARIANT, MOCK_CATALOG, { hair: 202, head: 302 })
    expect(resolved.fullHead).toBe(true)
    expect(resolved.face).toBe('face/full_hood')
    expect(resolved.accessory).toBeNull()
    expect(resolved.hair).toBeNull()
    expect(resolved.hairIgnored).toBe(true)
  })

  it('preserves manual hair/head on costume switch and clears them on character switch', () => {
    const state = { server: 'cn' as const, characterId: 1, costumeNumber: 5, hair: 202, head: 301 }
    const afterCostume = cascadeSelectCostume(state, 9, 2)
    expect(afterCostume.hair).toBe(202)
    expect(afterCostume.head).toBe(301)
    expect(afterCostume.colorId).toBe(2)

    const afterChar = cascadeSelectCharacter(afterCostume, 21)
    expect(afterChar.characterId).toBe(21)
    expect(afterChar.hair).toBeNull()
    expect(afterChar.head).toBeNull()
  })

  it('round-trips URL search params cleanly', () => {
    const params = selectionToSearchParams({
      server: 'jp',
      characterId: 21,
      unit: 'street',
      costumeNumber: 42,
      colorId: 3,
      hair: 202,
      head: 0,
    })
    const parsed = parseSelectionFromSearch(params)
    expect(parsed).toEqual({
      server: 'jp',
      characterId: 21,
      unit: 'street',
      costumeNumber: 42,
      colorId: 3,
      hair: 202,
      head: 0,
    })
  })
})
