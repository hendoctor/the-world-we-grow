import { validSave, flowing } from './chapter'
import { validWaterways } from './rootways'
import type { Surface } from './contracts'
import type { Snapshot } from './adventure'
import { travel, safe } from './motion'
import { inBounds } from '../world/basin'

// Read the previous walk only when no draft checkpoint exists. The old
// client drops perches, movable pieces and animal memories on re-save.
export const legacyPrefix = 'world-we-grow:rain-creek:cedar:v1:'
export const prefix = 'world-we-grow:rain-creek:cedar:creek-draft-2:'
const slots = [prefix + 'a', prefix + 'b']
const legacy = [legacyPrefix + 'a', legacyPrefix + 'b']
const maxLength = 40000
type Store = Pick<Storage, 'getItem' | 'setItem'>
interface RecordV1 {
  schema: 1
  terrain?: 2
  revision: number
  state: Snapshot
}

export function isSnapshot(value: unknown, land: Surface): value is Snapshot {
  if (!value || typeof value !== 'object') return false
  const s = value as Snapshot
  if (!validSave(s.chapter) || !s.chapter.started || !Number.isInteger(s.mask) || s.mask < 0 || s.mask > 7)
    return false
  if (!validWaterways(s.links, s.mask) || (!flowing(s.chapter) && (s.mask !== 0 || s.links.drawing !== -1)))
    return false
  if (s.chapter.seed === 'planted' && s.mask !== 7) return false
  const { point: p, view: v, offset: d } = s
  if (
    !Number.isFinite(d) ||
    d < 0 ||
    d > travel ||
    !v ||
    !Number.isFinite(v.yaw) ||
    !Number.isFinite(v.pitch) ||
    typeof v.first !== 'boolean'
  )
    return false
  if (Math.abs(v.pitch) > 1.4 || Math.abs(v.yaw) > Math.PI + 0.001) return false
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.z) && inBounds(p.x, p.z) && safe(land, p, d)
}
// Moving a valid older save by a few centimetres can be necessary under
// the new riverbank stems. Ignore *only* these new stems while validating
// the original record. Never rewrite a slot just to read it.
function checkpoint(r: RecordV1, land: Surface): Snapshot | undefined {
  const state = r.state
  if (isSnapshot(state, land)) return state
  if (r.terrain !== undefined) return
  const previous: Surface = {
    floor: land.floor,
    barriers: land.barriers,
    cylinders: (x, z) => land.cylinders(x, z).filter((c) => !c.riverside),
  }
  const old: unknown = r.state
  if (!isSnapshot(old, previous)) return
  const p = old.point
  for (let ring = 1; ring <= 22; ring++)
    for (let j = 0; j < 24; j++) {
      const a = j * 2.399963 + old.view.yaw
      const point = { x: p.x + ring * 0.071 * Math.cos(a), z: p.z + ring * 0.071 * Math.sin(a) }
      if (inBounds(point.x, point.z) && safe(land, point, old.offset)) return { ...old, point }
    }
}
export function browserStore(): Store | undefined {
  try {
    return window.localStorage
  } catch {
    return
  }
}
/** Keep two valid, independent revisions. Unknown schemas get no writes. */
export class Saves {
  revision = 0
  failed = false
  conflict = false
  private unreadable = false
  private reserved = new Set<string>()
  // A direct first write may create a walk only in an empty store. A read
  // narrows the comparison to the exact keys used to open this walk.
  private seen = new Map<string, string | null>([...slots, ...legacy].map(key => [key, null]))
  private slot = 1
  constructor(
    private land: Surface,
    private storage?: Store,
  ) {
    this.failed = !storage
  }
  read() {
    this.slot = 1
    this.revision = 0
    this.failed = !this.storage
    this.unreadable = this.conflict = false
    this.reserved.clear()
    this.seen.clear()
    return this.newest(slots) ?? this.newest(legacy)
  }
  private newest(names: string[]) {
    let found: RecordV1 | undefined
    for (let [i, key] of names.entries()) {
      let text
      try {
        text = this.storage?.getItem(key) ?? null
      } catch {
        // An unreadable slot could hold a newer walk. Keep the other slot
        // playable without claiming authority to overwrite either one.
        this.failed = this.unreadable = true
        continue
      }
      this.seen.set(key, text)
      if (!text) continue
      if (text.length > maxLength) {
        this.reserved.add(key)
        continue
      }
      try {
        const r = JSON.parse(text)
        if (r?.schema !== 1) {
          if (Number.isInteger(r?.schema)) this.reserved.add(key)
          continue
        }
        if (Number.isSafeInteger(r.revision) && r.revision > this.revision) {
          const state = checkpoint(r, this.land)
          if (!state) continue
          found = { ...r, state }
          this.revision = r.revision
          this.slot = i
        }
      } catch {
        /* Corruption in one slot leaves the other intact. */
      }
    }
    return found?.state
  }
  // Storage events can arrive after Skip or pagehide. Compare both slots
  // at the point of writing, including deletions and equal-revision edits.
  // This detects stale tabs, not simultaneous writes in separate processes.
  stale() {
    if (this.storage && !this.conflict && !this.unreadable) {
      try {
        for (const [key, previous] of this.seen) {
          if ((this.storage.getItem(key) ?? null) === previous) continue
          this.conflict = this.failed = true
          break
        }
      } catch {
        this.failed = this.unreadable = true
      }
    }
    return this.conflict
  }
  write(state: Snapshot) {
    if (!isSnapshot(state, this.land)) return false
    try {
      if (!this.storage) throw new Error('Local storage unavailable')
      let slot = 1 - this.slot
      if (this.reserved.has(slots[slot])) slot = 1 - slot
      if (this.reserved.has(slots[slot])) throw new Error('Incompatible save')
      const rev: RecordV1 = { schema: 1, terrain: 2, state, revision: this.revision + 1 }
      const text = JSON.stringify(rev)
      if (text.length > maxLength || !Number.isSafeInteger(rev.revision)) throw new Error('Save too large')
      if (this.stale() || this.unreadable) return false
      this.storage.setItem(slots[slot], text)
      this.seen.set(slots[slot], text)
      // Legacy saves no longer participate once this draft has its own slot.
      for (const key of legacy) this.seen.delete(key)
      this.slot = slot
      this.revision++
      this.failed = false
      return true
    } catch {
      this.failed = true
      return false
    }
  }
}
