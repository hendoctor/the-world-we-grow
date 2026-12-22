export type ScoreState = 'exploration' | 'discovery' | 'challenge' | 'restoration'
export interface MusicSituation {
  phase: 'intro' | 'listen' | 'trace' | 'open' | 'carry' | 'plant' | 'roam'
  location: string
  obstacle: boolean
  waterCleared: boolean
  seedProgress: number
  discoveryBits: number
}

/** Read-only musical context. Movement speed and sprint input are irrelevant. */
export class MusicDirector {
  private selected: ScoreState = 'exploration'
  private changedAt = -Infinity
  private obstacleSince = Infinity
  private obstacleUntil = -Infinity
  private discoveryUntil = -Infinity
  private restorationUntil = -Infinity
  private candidatePlace = ''
  private placeSince = 0
  private seen = new Set<string>()
  private previous?: MusicSituation
  reset() {
    this.selected = 'exploration'; this.changedAt = -Infinity
    this.obstacleSince = Infinity; this.obstacleUntil = this.discoveryUntil = this.restorationUntil = -Infinity
    this.candidatePlace = ''; this.seen.clear(); this.previous = undefined
  }
  update(s: MusicSituation, now: number): ScoreState {
    const previous = this.previous
    if (!previous) {
      this.seen.add(s.location)
      this.candidatePlace = s.location
      this.placeSince = now
      if (s.waterCleared || s.seedProgress > 0) this.restorationUntil = now + 24
    } else {
      if ((!previous.waterCleared && s.waterCleared) || s.seedProgress > previous.seedProgress)
        this.restorationUntil = now + 36
      if ((s.discoveryBits & ~previous.discoveryBits) !== 0) this.discoveryUntil = now + 18
    }
    if (s.location !== this.candidatePlace) { this.candidatePlace = s.location; this.placeSince = now }
    if (!this.seen.has(s.location) && now - this.placeSince >= 1.5) {
      this.seen.add(s.location); this.discoveryUntil = now + 18
    }
    if (s.obstacle) {
      if (!Number.isFinite(this.obstacleSince)) this.obstacleSince = now
      if (now - this.obstacleSince >= 1.25) this.obstacleUntil = now + 6
    } else this.obstacleSince = Infinity
    const desired: ScoreState = now < this.restorationUntil ? 'restoration'
      : now < this.obstacleUntil ? 'challenge' : now < this.discoveryUntil ? 'discovery'
      : s.waterCleared || s.seedProgress > 0 ? 'restoration' : s.phase === 'open' ? 'challenge' : 'exploration'
    const hold = now - this.changedAt
    if (desired !== this.selected && (hold >= 18 || (desired === 'restoration' && hold >= 8))) {
      this.selected = desired; this.changedAt = now
    } else if (!previous) this.changedAt = now
    this.previous = { ...s }
    return this.selected
  }
}
