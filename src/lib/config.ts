/**
 * Upstream asset & masterdata endpoints.
 * Public CORS (`*`) CDN provided by Moesekai (pjsk.moe) — keep visible attribution in UI & docs.
 */

export const COSTUME3D_SERVERS = ['cn', 'jp', 'tw', 'kr', 'en'] as const
export type Costume3dServer = (typeof COSTUME3D_SERVERS)[number]
export const DEFAULT_SERVER: Costume3dServer = 'cn'

export const SERVER_LABELS: Readonly<Record<Costume3dServer, string>> = {
  cn: '国服 (CN)',
  jp: '日服 (JP)',
  tw: '繁中 (TW)',
  kr: '韩服 (KR)',
  en: '国际 (EN)',
}

export type AssetLine = 'main' | 'backup'

export const ASSET_DOMAINS: Readonly<Record<AssetLine, string>> = {
  main: 'https://storage.pjsk.moe',
  backup: 'https://storage.exmeaning.com',
}

export const METADATA_DOMAINS: Readonly<Record<AssetLine, string>> = {
  main: 'https://metadata.pjsk.moe',
  backup: 'https://metadata.exmeaning.com',
}

export const MOE_STATIC_BASE_URL = 'https://moe.exmeaning.com'
export const TRANSLATION_COSTUMES_URL =
  'https://translation.exmeaning.com/files/translation/costumes.json'

export const COSTUME3D_FORMATS: Readonly<Record<string, number>> = {
  'directory-listing': 1,
  'costume-role': 1,
  costume: 1,
  'costume-optional-transform': 1,
  clip: 2,
  components: 1,
  asset: 1,
}

export const COSTUME3D_FORMS: Readonly<Record<string, number>> = {
  'costume-role': 1,
  costume: 1,
  'costume-model': 2,
  'costume-optional-transform': 1,
  'costume-motion': 1,
  texture: 3,
}
