import { Trash2, X } from 'lucide-react'
import { useMemo } from 'react'
import { getCharacterName, getUnitDisplayName } from '@/lib/characters'
import { SERVER_LABELS, type Costume3dServer } from '@/lib/config'
import { formatBytes } from '@/lib/format'
import type { AssetResolver } from '@/lib/resolver/AssetResolver'
import type { CachedItemMeta, CacheManifestSnapshot } from '@/types/costume3d'

const KIND_LABELS: Record<CachedItemMeta['kind'], string> = {
  'role-base': '基础包',
  costume: '服装',
  hair: '发型',
  head: '头饰',
  motion: '动作包',
}

export interface CacheManagerModalProps {
  open: boolean
  onClose: () => void
  manifest: (CacheManifestSnapshot & { cacheDir?: string }) | null
  resolver: AssetResolver
  onRemoveItem: (itemId: string) => void
  onRemoveCharacter: (characterId: number, server: string, unit: string) => void
  onTryItem: (item: CachedItemMeta) => void
}

interface CharacterCacheGroup {
  key: string
  server: string
  characterId: number
  unit: string
  items: CachedItemMeta[]
  uniqueBytes: number
  costumeCount: number
  hairCount: number
  headCount: number
  motionCount: number
}

export function CacheManagerModal({
  open,
  onClose,
  manifest,
  resolver,
  onRemoveItem,
  onRemoveCharacter,
  onTryItem,
}: CacheManagerModalProps) {
  const groups = useMemo<CharacterCacheGroup[]>(() => {
    if (!manifest) return []
    const byKey = new Map<
      string,
      {
        server: string
        characterId: number
        unit: string
        items: CachedItemMeta[]
        blobs: Set<string>
      }
    >()

    for (const item of Object.values(manifest.items)) {
      const key = `${item.server}:${item.characterId}-${item.unit}`
      let group = byKey.get(key)
      if (!group) {
        group = {
          server: item.server,
          characterId: item.characterId,
          unit: item.unit,
          items: [],
          blobs: new Set(),
        }
        byKey.set(key, group)
      }
      group.items.push(item)
      for (const sha of item.blobs) group.blobs.add(sha)
    }

    return [...byKey.entries()]
      .map(([key, g]) => {
        let uniqueBytes = 0
        for (const sha of g.blobs) {
          uniqueBytes += manifest.blobs[sha]?.bytes ?? 0
        }
        const sortedItems = [...g.items].sort((a, b) => {
          if (a.kind === 'role-base') return -1
          if (b.kind === 'role-base') return 1
          return b.savedAt.localeCompare(a.savedAt)
        })
        return {
          key,
          server: g.server,
          characterId: g.characterId,
          unit: g.unit,
          items: sortedItems,
          uniqueBytes,
          costumeCount: g.items.filter((i) => i.kind === 'costume').length,
          hairCount: g.items.filter((i) => i.kind === 'hair').length,
          headCount: g.items.filter((i) => i.kind === 'head').length,
          motionCount: g.items.filter((i) => i.kind === 'motion').length,
        }
      })
      .sort((a, b) => a.characterId - b.characterId || a.unit.localeCompare(b.unit))
  }, [manifest])

  if (!open) return null

  const blobCount = manifest ? Object.keys(manifest.blobs).length : 0

  return (
    <div
      className="modal-backdrop"
      id="cache-manager-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="本地离线缓存管理"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="cache-drawer" id="cache-manager-drawer">
        <div className="drawer-header">
          <h2>本地离线缓存管理</h2>
          <button
            type="button"
            id="close-cache-manager-btn"
            className="tool-icon-btn"
            aria-label="关闭缓存管理"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-summary">
          <div className="drawer-summary-stats">
            <span className="drawer-summary-bytes">
              {formatBytes(manifest?.totalBytes ?? 0)}
            </span>
            <span>
              共 {groups.length} 个角色版本 · {blobCount} 个去重 SHA-256 文件
            </span>
          </div>
          <div className="drawer-path">
            缓存目录：{manifest?.cacheDir ?? './cache'}
          </div>
        </div>

        <div className="drawer-body">
          {groups.length === 0 ? (
            <div className="wardrobe-empty">
              <p>
                <strong>本地硬盘尚未写入任何缓存文件（零静默落盘）</strong>
              </p>
              <p>
                点击衣柜卡片右上角的下载图标，或舞台右上角的「缓存当前穿搭」，即可将完整模型、贴图、动作与缩略图打包至本地，支持永久断网浏览。
              </p>
            </div>
          ) : (
            groups.map((group) => {
              const serverLabel =
                SERVER_LABELS[group.server as Costume3dServer] ?? group.server.toUpperCase()
              return (
                <div key={group.key} className="cache-char-group">
                  <div className="cache-char-header">
                    <div className="cache-char-info">
                      <img
                        src={resolver.resolveCharacterIconUrl(group.characterId)}
                        alt=""
                        className="cache-char-avatar"
                      />
                      <div>
                        <div className="cache-char-title">
                          {getCharacterName(group.characterId)} · {getUnitDisplayName(group.unit)}
                        </div>
                        <div className="cache-char-meta">
                          {serverLabel} · 服装 {group.costumeCount} / 发型 {group.hairCount} / 头饰{' '}
                          {group.headCount}
                          {group.motionCount > 0 ? ` / 动作包 ${group.motionCount}` : ''} ·{' '}
                          {formatBytes(group.uniqueBytes)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() =>
                        onRemoveCharacter(group.characterId, group.server, group.unit)
                      }
                    >
                      <Trash2 size={12} />
                      清空角色
                    </button>
                  </div>

                  <div className="cache-item-list">
                    {group.items
                      .filter((item) => item.kind !== 'role-base')
                      .map((item) => (
                        <div key={item.id} className="cache-item-row">
                          <div className="cache-item-main">
                            <span className="cache-kind-tag">{KIND_LABELS[item.kind]}</span>
                            <span className="cache-item-label" title={item.label}>
                              {item.label}
                            </span>
                          </div>
                          <div className="cache-item-actions">
                            <button
                              type="button"
                              className="mini-action-btn"
                              onClick={() => {
                                onTryItem(item)
                                onClose()
                              }}
                            >
                              {item.kind === 'motion' ? '应用动作' : '试穿'}
                            </button>
                            <button
                              type="button"
                              className="danger-btn"
                              title="移除该离线单品（共享文件自动保留）"
                              onClick={() => onRemoveItem(item.id)}
                            >
                              移除
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
