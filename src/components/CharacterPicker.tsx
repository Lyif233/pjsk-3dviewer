import { useState } from 'react'
import {
  getCharacterName,
  getHomeUnit,
  getUnitDisplayName,
  UNITS,
} from '@/lib/characters'
import type { AssetResolver } from '@/lib/resolver/AssetResolver'

export interface CharacterPickerProps {
  resolver: AssetResolver
  availableCharIds: ReadonlySet<number>
  cachedCharIds: ReadonlySet<number>
  selectedCharId: number
  onSelectCharacter: (characterId: number) => void
  availableUnitsForChar: string[]
  selectedUnit: string
  onSelectUnit: (unit: string) => void
}

export function CharacterPicker({
  resolver,
  availableCharIds,
  cachedCharIds,
  selectedCharId,
  onSelectCharacter,
  availableUnitsForChar,
  selectedUnit,
  onSelectUnit,
}: CharacterPickerProps) {
  const groups = UNITS.map((u) => ({
    ...u,
    visibleChars: u.charIds.filter((id) => availableCharIds.has(id)),
  })).filter((g) => g.visibleChars.length > 0)

  const homeField = getHomeUnit(selectedCharId)
  const [browsing, setBrowsing] = useState<{ forChar: number; unitId: string } | null>(null)

  const activeGroup =
    groups.find((g) =>
      browsing?.forChar === selectedCharId ? g.id === browsing.unitId : g.field === homeField,
    ) ?? groups[0]

  return (
    <div className="char-picker" id="character-picker">
      <div className="unit-tabs" role="tablist" aria-label="选择团体">
        {groups.map((group) => {
          const isShown = group.id === activeGroup?.id
          const holdsSelected = group.visibleChars.includes(selectedCharId)
          return (
            <button
              key={group.id}
              type="button"
              role="tab"
              id={`unit-tab-${group.id}`}
              aria-selected={isShown}
              data-active={isShown ? 'true' : undefined}
              title={group.name}
              style={{ '--tab-unit-color': group.color } as React.CSSProperties}
              className="unit-tab-btn"
              onClick={() => setBrowsing({ forChar: selectedCharId, unitId: group.id })}
            >
              <img
                src={resolver.resolveUnitIconUrl(group.field)}
                alt=""
                className="unit-tab-icon"
                loading="lazy"
                onError={(e) => {
                  ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                }}
              />
              <span>{group.shortName}</span>
              {holdsSelected && !isShown && (
                <span className="unit-selected-dot" style={{ background: group.color }} />
              )}
            </button>
          )
        })}
      </div>

      {activeGroup && (
        <div className="char-avatar-grid" role="group" aria-label={activeGroup.name}>
          {activeGroup.visibleChars.map((charId) => {
            const isSelected = charId === selectedCharId
            const hasCache = cachedCharIds.has(charId)
            return (
              <button
                key={charId}
                type="button"
                id={`char-btn-${charId}`}
                className="char-avatar-btn"
                data-selected={isSelected ? 'true' : undefined}
                style={{ '--char-unit-color': activeGroup.color } as React.CSSProperties}
                title={getCharacterName(charId)}
                onClick={() => onSelectCharacter(charId)}
              >
                <span className="char-avatar-ring">
                  <img
                    src={resolver.resolveCharacterIconUrl(charId)}
                    alt={getCharacterName(charId)}
                    className="char-avatar-img"
                    loading="lazy"
                  />
                  {hasCache && <span className="char-cached-dot" title="已有本地离线缓存" />}
                </span>
                <span className="char-avatar-name">{getCharacterName(charId, true)}</span>
              </button>
            )
          })}
        </div>
      )}

      {availableUnitsForChar.length > 1 && (
        <div className="vs-unit-row" role="group" aria-label="虚拟歌手支援团体版本">
          <span className="vs-unit-label">世界版本：</span>
          {availableUnitsForChar.map((unitField) => {
            const isSelected = unitField === selectedUnit
            const unitMeta = UNITS.find((u) => u.field === unitField)
            return (
              <button
                key={unitField}
                type="button"
                id={`vs-unit-${unitField}`}
                className="vs-unit-pill"
                data-selected={isSelected ? 'true' : undefined}
                title={getUnitDisplayName(unitField)}
                onClick={() => onSelectUnit(unitField)}
              >
                {unitMeta?.shortName ?? unitField}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
