import { type Footing, purchase } from '../game/contacts'
import { branchResponse } from '../game/response'
import { leverage } from '../game/traversal'
import type { Hold } from '../world/inventory'

// Use the physical constraint and journal. A loose beam may still obstruct
// the way, and a story milestone alone says nothing about an individual grip.
export function surfaceName(h: Hold, moved: boolean) {
  return moved && h.lodged ? h.name.replace(/^Lodged /, 'Loose ') : h.name
}

export function pullAdvice(h: Hold, u: number, footing: Footing, growth: number, seed: number) {
  const couldMove = (fraction: number, boost: number) =>
    branchResponse({
      footing: purchase[footing],
      grip: 1,
      growth,
      seed: boost,
      lever: leverage(h, fraction),
      tension: 1,
      yieldN: h.force,
    }).yields
  if (couldMove(u, seed)) return 'The log is starting to give'
  if (footing === 'water') return 'Roots slip in the creek · Try the bank'
  if (!couldMove(1, seed))
    return footing === 'stone' ? 'Roots slip on stone · Try soil' : 'Roots need firmer soil'
  if (seed < 0.1 && couldMove(u, 1)) return 'Try the end or plant a cone nearby'
  return 'Try gripping closer to the end'
}
