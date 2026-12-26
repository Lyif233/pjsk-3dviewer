import { Ban, Check, Crown, Download, Scissors, Search, Shirt, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getCostumeThumbnailName,
  translateColorName,
  translateCostumeName,
} from '@/lib/data/masterdata'
import { blocked } from '@/lib/look/look'
import type { HeadGroup, ResolvedLook, RoleCostume } from '@/lib/look/types'
import type { AssetResolver } from '@/lib/resolver/AssetResolver'
import type {
  Costume3dCatalog,
  Costume3dPart,
  CostumeTranslations,
  ICostumeInfo,
} from '@/types/costume3d'

export type WardrobeTab = 'costume' | 'hair' | 'head'

const PAGE_SIZE = 48

function CacheBadgeButton({
  cached,
  progress,
  onSave,
}: {
  cached: boolean
  progress: number | null
  onSave: () => void
}) {
  if (progress != null) {
    const pct = Math.max(0.06, Math.min(1, progress))
    const r = 9
    const c = 2 * Math.PI * r
    return (
      <button
        type="button"
        className="w-card-cache-btn"
        data-state="downloading"
        disabled
        title={`正在缓存到本地 (${Math.round(pct * 100)}%)`}
      >
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <circle cx="11" cy="11" r={r} fill="none" stroke="#dce5e9" strokeWidth="2.4" />
          <circle
            cx="11"
            cy="11"
            r={r}
            fill="none"
            stroke="#1e9e96"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - pct)}
            transform="rotate(-90 11 11)"
          />
        </svg>
      </button>
    )
  }

  if (cached) {
    return (
      <button
        type="button"
        className="w-card-cache-btn"
        data-state="cached"
        disabled
        title="已缓存到本地离线包 ✓"
        aria-label="已缓存"
      >
        <Check size={13} strokeWidth={3} />
      </button>
    )
  }

  return (
    <button
      type="button"
      className="w-card-cache-btn"
      title="保存到本地离线包"
      aria-label="保存到本地离线包"
      onClick={(e) => {
        e.stopPropagation()
        onSave()
      }}
    >
      <Download size={13} />
    </button>
  )
}

function SmartThumb({
  primaryUrl,
  fallbackUrl,
  kind,
}: {
  primaryUrl: string | null
  fallbackUrl?: string | null
  kind: WardrobeTab | 'none'
}) {
  const [errorState, setErrorState] = useState<{
    forUrl: string | null
    stage: 'fallback' | 'failed'
  } | null>(null)

  if (kind === 'none') {
    return (
      <div className="w-card-fallback">
        <Ban size={26} />
      </div>
    )
  }

  const currentStage = errorState?.forUrl === primaryUrl ? errorState.stage : 'primary'
  const effectiveSrc =
    currentStage === 'primary'
      ? primaryUrl
      : currentStage === 'fallback'
        ? (fallbackUrl ?? null)
        : null

  if (!effectiveSrc) {
    return (
      <div className="w-card-fallback">
        {kind === 'costume' ? (
          <Shirt size={26} />
        ) : kind === 'hair' ? (
          <Scissors size={26} />
        ) : (
          <Crown size={26} />
        )}
      </div>
    )
  }

  return (
    <img
      src={effectiveSrc}
      alt=""
      className="w-card-thumb"
      loading="lazy"
      onError={() => {
        if (currentStage === 'primary' && fallbackUrl && fallbackUrl !== primaryUrl) {
          setErrorState({ forUrl: primaryUrl, stage: 'fallback' })
        } else {
          setErrorState({ forUrl: primaryUrl, stage: 'failed' })
        }
      }}
    />
  )
}

export interface WardrobePanelProps {
  resolver: AssetResolver
  catalog: Costume3dCatalog | null
  costumeMaster: Map<number, ICostumeInfo>
  translations: CostumeTranslations | null
  unitColor: string
  tab: WardrobeTab
  onTabChange: (tab: WardrobeTab) => void

  costumes: RoleCostume[]
  hairs: Costume3dPart[]
  heads: HeadGroup[]

  selectedCostumeNumber: number | null
  selectedColorId: number
  manualHairId: number | null
  manualHeadId: number | null
  look: ResolvedLook | null

  onSelectCostume: (costumeNumber: number, colorId?: number) => void
  onSelectHair: (hairId: number | null) => void
  onSelectHead: (headId: number | null) => void

  isCachedKey: (key: string) => boolean
  progressOfKey: (key: string) => number | null
  onCacheCostume: (costumeNumber: number) => void
  onCacheHair: (costume3dId: number) => void
  onCacheHead: (headGroupKey: string) => void
}

export function WardrobePanel({
  resolver,
  catalog,
  costumeMaster,
  translations,
  unitColor,
  tab,
  onTabChange,
  costumes,
  hairs,
  heads,
  selectedCostumeNumber,
  selectedColorId,
  manualHairId,
  manualHeadId,
  look,
  onSelectCostume,
  onSelectHair,
  onSelectHead,
  isCachedKey,
  progressOfKey,
  onCacheCostume,
  onCacheHair,
  onCacheHead,
}: WardrobePanelProps) {
  const [query, setQuery] = useState('')
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const normalizedQuery = query.trim().toLowerCase()
  const rolePrefix = catalog
    ? `${resolver.server}:${catalog.role.characterId}-${catalog.role.unit}`
    : ''
  const pageKey = `${tab}|${normalizedQuery}|${rolePrefix}`
  const [pageState, setPageState] = useState({ key: pageKey, limit: PAGE_SIZE })
  const limit = pageState.key === pageKey ? pageState.limit : PAGE_SIZE

  const filteredCostumes = useMemo(() => {
    if (!normalizedQuery) return costumes
    return costumes.filter((c) => {
      const info = costumeMaster.get(c.costumeNumber)
      const raw = info?.name || c.name
      const zh = translateCostumeName(raw, translations)
      return (
        zh.toLowerCase().includes(normalizedQuery) ||
        raw.toLowerCase().includes(normalizedQuery) ||
        `#${c.costumeNumber}`.includes(normalizedQuery) ||
        String(c.costumeNumber) === normalizedQuery
      )
    })
  }, [costumes, costumeMaster, translations, normalizedQuery])

  const filteredHairs = useMemo(() => {
    if (!normalizedQuery) return hairs
    return hairs.filter((h) => {
      const cNum = h.costumeNumber ?? 0
      const raw =
        h.name || (cNum > 0 ? costumeMaster.get(cNum)?.name : '默认发型') || '默认发型'
      const zh = translateCostumeName(raw, translations)
      return (
        zh.toLowerCase().includes(normalizedQuery) ||
        raw.toLowerCase().includes(normalizedQuery) ||
        (cNum > 0 && `#${cNum}`.includes(normalizedQuery))
      )
    })
  }, [hairs, costumeMaster, translations, normalizedQuery])

  const filteredHeads = useMemo(() => {
    if (!normalizedQuery) return heads
    return heads.filter((g) => {
      const raw = g.name || costumeMaster.get(g.costumeNumber)?.name || ''
      const zh = translateCostumeName(raw, translations)
      return (
        zh.toLowerCase().includes(normalizedQuery) ||
        raw.toLowerCase().includes(normalizedQuery) ||
        (g.costumeNumber > 0 && `#${g.costumeNumber}`.includes(normalizedQuery))
      )
    })
  }, [heads, costumeMaster, translations, normalizedQuery])

  const activeTotal =
    tab === 'costume'
      ? filteredCostumes.length
      : tab === 'hair'
        ? filteredHairs.length
        : filteredHeads.length

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || limit >= activeTotal) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPageState({ key: pageKey, limit: limit + PAGE_SIZE })
        }
      },
      { rootMargin: '320px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [limit, activeTotal, pageKey])

  const thumbUrlsFor = (costumeNumber: number, partType: string, colorId: number) => {
    if (!catalog || costumeNumber <= 0) return { primary: null, fallback: null }
    const name = getCostumeThumbnailName(
      costumeMaster.get(costumeNumber),
      partType,
      colorId,
      catalog.role.characterId,
    )
    if (!name) return { primary: null, fallback: null }
    return {
      primary: resolver.resolveCostumeThumbnailUrl(name),
      fallback: resolver.server !== 'jp' ? resolver.resolveCostumeThumbnailUrl(name, 'jp') : null,
    }
  }

  const hairTabHiddenByFullHead = Boolean(look?.fullHead)

  return (
    <>
      <div className="wardrobe-tabs" role="tablist" aria-label="衣柜分类">
        <button
          type="button"
          role="tab"
          id="wardrobe-tab-costume"
          className="wardrobe-tab-btn"
          aria-selected={tab === 'costume'}
          data-active={tab === 'costume' ? 'true' : undefined}
          onClick={() => onTabChange('costume')}
        >
          <span>服装</span>
          <span className="wardrobe-tab-count">{costumes.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="wardrobe-tab-hair"
          className="wardrobe-tab-btn"
          aria-selected={tab === 'hair'}
          data-active={tab === 'hair' ? 'true' : undefined}
          onClick={() => onTabChange('hair')}
        >
          <span>发型</span>
          <span className="wardrobe-tab-count">{hairTabHiddenByFullHead ? '锁定' : hairs.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="wardrobe-tab-head"
          className="wardrobe-tab-btn"
          aria-selected={tab === 'head'}
          data-active={tab === 'head' ? 'true' : undefined}
          onClick={() => onTabChange('head')}
        >
          <span>头饰</span>
          <span className="wardrobe-tab-count">{heads.length}</span>
        </button>
      </div>

      <div className="wardrobe-search-row">
        <div className="search-box">
          <Search size={15} />
          <input
            type="search"
            id="wardrobe-search-input"
            className="search-input"
            placeholder="搜索服装 / 发型 / 头饰名称或 #编号…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="清除搜索"
              onClick={() => setQuery('')}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {tab === 'hair' && manualHairId != null && !hairTabHiddenByFullHead && (
        <div className="override-bar">
          <span>已手动锁定发型（换装时保持生效）</span>
          <button
            type="button"
            className="override-reset-btn"
            onClick={() => onSelectHair(null)}
          >
            恢复跟随服装
          </button>
        </div>
      )}

      {tab === 'head' && manualHeadId != null && (
        <div className="override-bar">
          <span>{manualHeadId === 0 ? '已手动设为「无头饰」' : '已手动锁定头饰（换装时保持生效）'}</span>
          <button
            type="button"
            className="override-reset-btn"
            onClick={() => onSelectHead(null)}
          >
            恢复跟随服装
          </button>
        </div>
      )}

      <div
        className="wardrobe-scroll"
        id="wardrobe-card-scroll"
        style={{ '--card-tint': unitColor } as React.CSSProperties}
      >
        {!catalog ? (
          <div className="wardrobe-empty">正在读取角色衣柜目录…</div>
        ) : tab === 'hair' && hairTabHiddenByFullHead ? (
          <div className="wardrobe-empty">
            <p>
              当前佩戴的头饰「<strong>{look?.head?.name || '整头造型'}</strong>
              」自带完整脸部与发型（<code>head_and_hair</code>），独立发型选择已隐藏。
            </p>
            <button
              type="button"
              className="top-btn"
              onClick={() => {
                onSelectHead(0)
                onTabChange('hair')
              }}
            >
              卸下整头造型以自由选择发型
            </button>
          </div>
        ) : tab === 'costume' ? (
          filteredCostumes.length === 0 ? (
            <div className="wardrobe-empty">没有找到匹配的服装。</div>
          ) : (
            <div className="wardrobe-grid">
              {filteredCostumes.slice(0, limit).map((costume) => {
                const isSelected = costume.costumeNumber === selectedCostumeNumber
                const info = costumeMaster.get(costume.costumeNumber)
                const rawName = info?.name || costume.name || `服装 #${costume.costumeNumber}`
                const title = translateCostumeName(rawName, translations)
                const shownColorId = isSelected
                  ? selectedColorId
                  : (costume.colors[0]?.colorId ?? 1)
                const thumb = thumbUrlsFor(costume.costumeNumber, 'body', shownColorId)
                const cacheKey = `costume:${rolePrefix}:${costume.costumeNumber}`

                return (
                  <div
                    key={costume.costumeNumber}
                    className="w-card"
                    data-selected={isSelected ? 'true' : undefined}
                  >
                    <div className="w-card-tile-wrap">
                      <button
                        type="button"
                        id={`costume-card-${costume.costumeNumber}`}
                        className="w-card-tile"
                        data-selected={isSelected ? 'true' : undefined}
                        title={title}
                        onClick={() => onSelectCostume(costume.costumeNumber)}
                      >
                        <SmartThumb
                          primaryUrl={thumb.primary}
                          fallbackUrl={thumb.fallback}
                          kind="costume"
                        />
                        {isSelected && (
                          <span className="w-card-selected-badge">
                            <Check size={12} strokeWidth={3} />
                          </span>
                        )}
                        {costume.colors.length > 1 && (
                          <span className="w-card-tag">{costume.colors.length} 色</span>
                        )}
                      </button>
                      <CacheBadgeButton
                        cached={isCachedKey(cacheKey)}
                        progress={progressOfKey(cacheKey)}
                        onSave={() => onCacheCostume(costume.costumeNumber)}
                      />
                    </div>
                    <p className="w-card-title" title={title}>
                      {title}
                    </p>
                    <p className="w-card-sub">#{costume.costumeNumber}</p>
                    {costume.colors.length > 1 && (
                      <div className="w-card-swatches">
                        {costume.colors.map((col) => {
                          const colThumb = thumbUrlsFor(
                            costume.costumeNumber,
                            'body',
                            col.colorId,
                          )
                          const colLabel = translateColorName(
                            col.colorName,
                            col.colorId,
                            translations,
                          )
                          const activeSwatch = isSelected && selectedColorId === col.colorId
                          return (
                            <button
                              key={col.colorId}
                              type="button"
                              className="w-swatch-btn"
                              data-selected={activeSwatch ? 'true' : undefined}
                              title={`${title} · ${colLabel}`}
                              onClick={() => onSelectCostume(costume.costumeNumber, col.colorId)}
                            >
                              {colThumb.primary ? (
                                <img
                                  src={colThumb.primary}
                                  alt={colLabel}
                                  loading="lazy"
                                  onError={(e) => {
                                    if (
                                      colThumb.fallback &&
                                      e.currentTarget.src !== colThumb.fallback
                                    ) {
                                      e.currentTarget.src = colThumb.fallback
                                    } else {
                                      e.currentTarget.style.display = 'none'
                                    }
                                  }}
                                />
                              ) : (
                                col.colorId
                              )}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )
        ) : tab === 'hair' ? (
          filteredHairs.length === 0 ? (
            <div className="wardrobe-empty">没有找到匹配的发型。</div>
          ) : (
            <div className="wardrobe-grid">
              {filteredHairs.slice(0, limit).map((hair) => {
                const cNum = hair.costumeNumber ?? 0
                const isWorn = look?.hair?.costume3dId === hair.costume3dId
                const rawName =
                  hair.name ||
                  (cNum > 0 ? costumeMaster.get(cNum)?.name : '默认初始发型') ||
                  '默认初始发型'
                const title = translateCostumeName(rawName, translations)
                const thumb =
                  cNum === 0
                    ? {
                        primary: resolver.resolveCharacterIconUrl(catalog.role.characterId),
                        fallback: null,
                      }
                    : thumbUrlsFor(cNum, 'hair', hair.colorId)
                const isConflict = blocked(catalog, look?.head, hair)
                const cacheKey = `hair:${rolePrefix}:${hair.costume3dId}`

                return (
                  <div
                    key={hair.costume3dId}
                    className="w-card"
                    data-selected={isWorn ? 'true' : undefined}
                  >
                    <div className="w-card-tile-wrap">
                      <button
                        type="button"
                        id={`hair-card-${hair.costume3dId}`}
                        className="w-card-tile"
                        data-selected={isWorn ? 'true' : undefined}
                        title={
                          isConflict
                            ? `${title}（与当前头饰存在冲突）`
                            : title
                        }
                        onClick={() =>
                          onSelectHair(
                            manualHairId === hair.costume3dId ? null : hair.costume3dId,
                          )
                        }
                      >
                        <SmartThumb
                          primaryUrl={thumb.primary}
                          fallbackUrl={thumb.fallback}
                          kind="hair"
                        />
                        {isWorn && (
                          <span className="w-card-selected-badge">
                            <Check size={12} strokeWidth={3} />
                          </span>
                        )}
                        {isConflict && <span className="w-card-tag">与头饰互斥</span>}
                      </button>
                      <CacheBadgeButton
                        cached={isCachedKey(cacheKey)}
                        progress={progressOfKey(cacheKey)}
                        onSave={() => onCacheHair(hair.costume3dId)}
                      />
                    </div>
                    <p className="w-card-title" title={title}>
                      {title}
                    </p>
                    <p className="w-card-sub">{cNum === 0 ? '角色默认' : `#${cNum}`}</p>
                  </div>
                )
              })}
            </div>
          )
        ) : (
          <div className="wardrobe-grid">
            {!normalizedQuery && (
              <div
                className="w-card"
                data-selected={look?.head == null ? 'true' : undefined}
              >
                <div className="w-card-tile-wrap">
                  <button
                    type="button"
                    id="head-card-none"
                    className="w-card-tile"
                    data-selected={look?.head == null ? 'true' : undefined}
                    title="不佩戴任何头饰"
                    onClick={() => onSelectHead(manualHeadId === 0 ? null : 0)}
                  >
                    <SmartThumb primaryUrl={null} kind="none" />
                    {look?.head == null && (
                      <span className="w-card-selected-badge">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                </div>
                <p className="w-card-title">无头饰</p>
                <p className="w-card-sub">卸下头饰</p>
              </div>
            )}

            {filteredHeads.slice(0, limit).map((group) => {
              const activePart =
                group.parts.find((p) => p.costume3dId === look?.head?.costume3dId) ?? null
              const isSelected = activePart !== null
              const shownPart = activePart ?? group.parts[0]
              const rawName =
                group.name ||
                costumeMaster.get(group.costumeNumber)?.name ||
                `头饰 #${group.costumeNumber}`
              const title = translateCostumeName(rawName, translations)
              const thumb = thumbUrlsFor(group.costumeNumber, 'head', shownPart.colorId)
              const cacheKey = `head:${rolePrefix}:${group.key}`

              return (
                <div
                  key={group.key}
                  className="w-card"
                  data-selected={isSelected ? 'true' : undefined}
                >
                  <div className="w-card-tile-wrap">
                    <button
                      type="button"
                      id={`head-card-${group.key}`}
                      className="w-card-tile"
                      data-selected={isSelected ? 'true' : undefined}
                      title={title}
                      onClick={() =>
                        onSelectHead(
                          manualHeadId === shownPart.costume3dId ? null : shownPart.costume3dId,
                        )
                      }
                    >
                      <SmartThumb
                        primaryUrl={thumb.primary}
                        fallbackUrl={thumb.fallback}
                        kind="head"
                      />
                      {isSelected && (
                        <span className="w-card-selected-badge">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                      {group.headType === 'head_and_hair' && (
                        <span className="w-card-tag">整头造型</span>
                      )}
                    </button>
                    <CacheBadgeButton
                      cached={isCachedKey(cacheKey)}
                      progress={progressOfKey(cacheKey)}
                      onSave={() => onCacheHead(group.key)}
                    />
                  </div>
                  <p className="w-card-title" title={title}>
                    {title}
                  </p>
                  <p className="w-card-sub">
                    {group.costumeNumber > 0 ? `#${group.costumeNumber}` : '通用头饰'}
                  </p>
                  {group.parts.length > 1 && (
                    <div className="w-card-swatches">
                      {group.parts.map((part) => {
                        const pThumb = thumbUrlsFor(group.costumeNumber, 'head', part.colorId)
                        const pLabel = translateColorName(
                          part.colorName,
                          part.colorId,
                          translations,
                        )
                        const activeSwatch = look?.head?.costume3dId === part.costume3dId
                        return (
                          <button
                            key={part.costume3dId}
                            type="button"
                            className="w-swatch-btn"
                            data-selected={activeSwatch ? 'true' : undefined}
                            title={`${title} · ${pLabel}`}
                            onClick={() => onSelectHead(part.costume3dId)}
                          >
                            {pThumb.primary ? (
                              <img
                                src={pThumb.primary}
                                alt={pLabel}
                                loading="lazy"
                                onError={(e) => {
                                  if (
                                    pThumb.fallback &&
                                    e.currentTarget.src !== pThumb.fallback
                                  ) {
                                    e.currentTarget.src = pThumb.fallback
                                  } else {
                                    e.currentTarget.style.display = 'none'
                                  }
                                }}
                              />
                            ) : (
                              part.colorId
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <div ref={sentinelRef} style={{ height: 1 }} />
      </div>
    </>
  )
}
