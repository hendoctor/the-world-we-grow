import { Ray, Vector3, type PerspectiveCamera } from 'three'
import type { Adventure } from '../game/adventure'
import { bridgeArm } from '../game/bridge'
import { reach } from '../game/contacts'
import type { Grip } from '../game/contracts'
import { gripTarget, WIND, windPoint, type Target } from '../game/grapple'
import { clamp } from '../game/math'
import { liftLimit } from '../game/traversal'
import { riverbed } from '../world/basin'
import { fallen } from '../world/landmarks'

type Bounds = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
export interface Drag {
  target: Target
  sample(x: number, y: number): Grip
}

/** Cast from the actual lens, including its shoulder offset and zoom. Only
 * movable members compete for a press. Compare front surfaces before
 * considering the extra finger tolerance for a thin or distant stick. */
export function pickGrip(
  g: Adventure,
  camera: PerspectiveCamera,
  box: Bounds,
  x: number,
  y: number,
  touch: boolean,
): Drag | undefined {
  if (g.gesture || g.traverse.hanging || !box.width || !box.height || !Number.isFinite(x + y)) return
  if (x < box.left || y < box.top || x > box.left + box.width || y > box.top + box.height) return
  const ndc = new Vector3(((x - box.left) * 2) / box.width - 1, 1 - ((y - box.top) * 2) / box.height, 0)
  const eye = camera.position
  const ray = new Ray(eye, ndc.unproject(camera).sub(eye).normalize())
  const look = camera.getWorldDirection(new Vector3())
  const metres = 2 / (camera.projectionMatrix.elements[5] * box.height)
  const a = new Vector3(),
    b = new Vector3(),
    p = new Vector3(),
    arm = new Vector3()
  const bodies = g.contacts.bodies
  let target: Target | undefined,
    depth = 0,
    score = Infinity,
    u = 0
  const consider = (id: string | number, radius: number, stone = false) => {
    const sq = ray.distanceSqToSegment(a, b, undefined, p)
    arm.copy(p).sub(eye)
    const d = arm.dot(look)
    if (d < camera.near || d > camera.far) return
    const miss = Math.sqrt(sq) - radius
    const margin = (touch ? 17 : 6) * metres * d
    if (miss > margin) return
    const rank =
      miss > 0
        ? 100 + miss / margin + d * 0.005
        : arm.dot(ray.direction) - Math.sqrt(Math.max(0, radius * radius - sq))
    if (rank >= score) return
    const fraction = stone ? 0.5 : clamp(p.distanceTo(a) / Math.max(a.distanceTo(b), 0.001))
    const candidate = gripTarget(g, id, fraction)
    if (!candidate || bridgeArm(eye, arm, 0.02) < 0.999) return
    if (!g.contacts.clear(eye, candidate.point, g.log.offset, candidate.anchor?.h ?? 'windfall', 0.02)) return
    target = candidate
    u = fraction
    depth = d
    score = rank
  }
  if (Math.abs(g.actor.z - fallen.a.z) < reach + 3) {
    a.copy(windPoint(g, 0, true))
    b.copy(windPoint(g, 1, true))
    consider(WIND, fallen.r)
  }
  for (const h of bodies.nearby(g.actor, reach + 0.5)) {
    if (!h.mass) continue
    a.copy(bodies.point(h, 0))
    b.copy(bodies.point(h, 1))
    consider(h.id, h.r, !!h.stone)
  }
  if (!target) return

  // Freeze the drag basis at contact. Camera follow, root compression and
  // the moving log must never feed the next frame's error back into itself.
  const { id, anchor } = target
  const right = new Vector3(-look.z, 0, look.x).normalize()
  const liftable = !!anchor && anchor.h.mass <= liftLimit(g.actor)
  const timber = anchor?.h.lodged ? anchor.h : undefined
  const origin = timber && bodies.point(timber, u)
  const scale = metres * depth
  const slope = clamp(-ray.direction.y, 0.34, 1)
  let start = true,
    moved = false
  return {
    target,
    sample(px, py) {
      const dx = clamp(px - x, -box.width * 2, box.width * 2)
      const dy = clamp(y - py, -box.height * 2, box.height * 2)
      moved ||= Math.hypot(dx, dy) >= (touch ? 5 : 2)
      const up = moved ? dy * scale : 0
      // Down pulls a heavy span toward us. A light piece can also follow
      // the finger up off the ground, even when looking almost level.
      const rising = liftable && up > 0
      const incline = Math.max(0.25, slope - up / depth)
      const forward = rising ? up * slope : up / incline
      const side = moved ? dx * scale * (rising ? 1 : clamp(1 + forward / depth, 0.45, 1.6)) : 0
      const offset = {
        x: right.x * side + right.z * forward,
        y: liftable ? up * Math.sqrt(1 - slope * slope) : 0,
        z: right.z * side - right.x * forward,
      }
      // As the end climbs the bank it also rises on screen. Project that
      // rise back along the pull so dragging down still brings it closer.
      if (origin && timber && up < 0) {
        const bed = riverbed(origin.x + offset.x, origin.z + offset.z)
        const rise = clamp(bed + timber.r + 0.12 - origin.y, 0, 1.15)
        const correction = Math.min(2, rise / incline) * clamp(-up / 0.9)
        offset.x -= right.z * correction
        offset.z += right.x * correction
      }
      const grip = { id, u, start, offset }
      start = false
      return grip
    },
  }
}
