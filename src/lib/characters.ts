export interface UnitDefinition {
  id: 'ln' | 'mmj' | 'vbs' | 'ws' | '25ji' | 'vs'
  field: 'light_sound' | 'idol' | 'street' | 'theme_park' | 'school_refusal' | 'piapro'
  tabCode: 'ln' | 'mj' | 'vb' | 'ws' | '25' | 'vs'
  shortName: string
  name: string
  color: string
  charIds: readonly number[]
}

export const UNITS: readonly UnitDefinition[] = [
  {
    id: 'ln',
    field: 'light_sound',
    tabCode: 'ln',
    shortName: 'L/n',
    name: 'Leo/need',
    color: '#4455DD',
    charIds: [1, 2, 3, 4],
  },
  {
    id: 'mmj',
    field: 'idol',
    tabCode: 'mj',
    shortName: 'MMJ',
    name: 'MORE MORE JUMP!',
    color: '#67C23A',
    charIds: [5, 6, 7, 8],
  },
  {
    id: 'vbs',
    field: 'street',
    tabCode: 'vb',
    shortName: 'VBS',
    name: 'Vivid BAD SQUAD',
    color: '#EE1166',
    charIds: [9, 10, 11, 12],
  },
  {
    id: 'ws',
    field: 'theme_park',
    tabCode: 'ws',
    shortName: 'WxS',
    name: 'Wonderlands×Showtime',
    color: '#FF9900',
    charIds: [13, 14, 15, 16],
  },
  {
    id: '25ji',
    field: 'school_refusal',
    tabCode: '25',
    shortName: '25时',
    name: '25时，夜访中。',
    color: '#884499',
    charIds: [17, 18, 19, 20],
  },
  {
    id: 'vs',
    field: 'piapro',
    tabCode: 'vs',
    shortName: 'VS',
    name: '虚拟歌手',
    color: '#33CCBB',
    charIds: [21, 22, 23, 24, 25, 26],
  },
] as const

export interface CharacterDefinition {
  id: number
  name: string
  shortName: string
  jpName: string
  homeUnit: UnitDefinition['field']
}

export const CHARACTERS: Readonly<Record<number, CharacterDefinition>> = {
  1: { id: 1, name: '星乃一歌', shortName: '一歌', jpName: '星乃一歌', homeUnit: 'light_sound' },
  2: { id: 2, name: '天马咲希', shortName: '咲希', jpName: '天馬咲希', homeUnit: 'light_sound' },
  3: { id: 3, name: '望月穗波', shortName: '穗波', jpName: '望月穂波', homeUnit: 'light_sound' },
  4: { id: 4, name: '日野森志步', shortName: '志步', jpName: '日野森志歩', homeUnit: 'light_sound' },
  5: { id: 5, name: '花里实乃理', shortName: '实乃理', jpName: '花里みのり', homeUnit: 'idol' },
  6: { id: 6, name: '桐谷遥', shortName: '遥', jpName: '桐谷遥', homeUnit: 'idol' },
  7: { id: 7, name: '桃井爱莉', shortName: '爱莉', jpName: '桃井愛莉', homeUnit: 'idol' },
  8: { id: 8, name: '日野森雫', shortName: '雫', jpName: '日野森雫', homeUnit: 'idol' },
  9: { id: 9, name: '小豆泽心羽', shortName: '心羽', jpName: '小豆沢こはね', homeUnit: 'street' },
  10: { id: 10, name: '白石杏', shortName: '杏', jpName: '白石杏', homeUnit: 'street' },
  11: { id: 11, name: '东云彰人', shortName: '彰人', jpName: '東雲彰人', homeUnit: 'street' },
  12: { id: 12, name: '青柳冬弥', shortName: '冬弥', jpName: '青柳冬弥', homeUnit: 'street' },
  13: { id: 13, name: '天马司', shortName: '司', jpName: '天馬司', homeUnit: 'theme_park' },
  14: { id: 14, name: '凤笑梦', shortName: '笑梦', jpName: '鳳えむ', homeUnit: 'theme_park' },
  15: { id: 15, name: '草薙宁宁', shortName: '宁宁', jpName: '草薙寧々', homeUnit: 'theme_park' },
  16: { id: 16, name: '神代类', shortName: '类', jpName: '神代類', homeUnit: 'theme_park' },
  17: { id: 17, name: '宵崎奏', shortName: '奏', jpName: '宵崎奏', homeUnit: 'school_refusal' },
  18: { id: 18, name: '朝比奈真冬', shortName: '真冬', jpName: '朝比奈まふゆ', homeUnit: 'school_refusal' },
  19: { id: 19, name: '东云绘名', shortName: '绘名', jpName: '東雲絵名', homeUnit: 'school_refusal' },
  20: { id: 20, name: '晓山瑞希', shortName: '瑞希', jpName: '暁山瑞希', homeUnit: 'school_refusal' },
  21: { id: 21, name: '初音未来', shortName: '初音', jpName: '初音ミク', homeUnit: 'piapro' },
  22: { id: 22, name: '镜音铃', shortName: '铃', jpName: '鏡音リン', homeUnit: 'piapro' },
  23: { id: 23, name: '镜音连', shortName: '连', jpName: '鏡音レン', homeUnit: 'piapro' },
  24: { id: 24, name: '巡音流歌', shortName: '流歌', jpName: '巡音ルカ', homeUnit: 'piapro' },
  25: { id: 25, name: 'MEIKO', shortName: 'MEIKO', jpName: 'MEIKO', homeUnit: 'piapro' },
  26: { id: 26, name: 'KAITO', shortName: 'KAITO', jpName: 'KAITO', homeUnit: 'piapro' },
}

export function getUnitByField(field: string): UnitDefinition | undefined {
  return UNITS.find((u) => u.field === field)
}

export function getUnitById(id: string): UnitDefinition | undefined {
  return UNITS.find((u) => u.id === id)
}

export function getHomeUnit(characterId: number): string {
  return CHARACTERS[characterId]?.homeUnit ?? 'piapro'
}

export function getUnitColor(unitField: string): string {
  return getUnitByField(unitField)?.color ?? '#33CCBB'
}

export function getUnitDisplayName(unitField: string): string {
  return getUnitByField(unitField)?.name ?? unitField
}

export function getCharacterName(characterId: number, short = false): string {
  const entry = CHARACTERS[characterId]
  if (!entry) return `角色 #${characterId}`
  return short ? entry.shortName : entry.name
}
