import * as T from 'three'

type Band = { start: number; end: number; box: T.Box3 }
const bands = new WeakMap<T.BufferGeometry, Band[]>()

// Spatially order the indices of the three stationary landscapes. A single
// draw still covers the entire visible interval. Vertex buffers keep their
// original order so the paw solver reads exactly the same ground triangles.
// For windblown foliage include the full displacement in the per-band box.
// Each camera reselects draw ranges, including depth before reflection.
export function sectionBands(mesh: T.Mesh, key: (vertex: number, x: number) => number, margin = 0.12) {
  const g = mesh.geometry,
    idx = g.getIndex()!,
    p = g.getAttribute('position')
  const bins = new Map<number, number[]>()
  const point = new T.Vector3()
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i)
    const id = key(a, p.getX(a))
    let list = bins.get(id)
    if (!list) {
      list = []
      bins.set(id, list)
    }
    list.push(a, idx.getX(i + 1), idx.getX(i + 2))
  }
  let cursor = 0
  const ordered: Band[] = []
  for (const id of Array.from(bins.keys()).sort((a, b) => a - b)) {
    const box = new T.Box3(),
      start = cursor
    for (const v of bins.get(id)!) {
      idx.setX(cursor++, v)
      box.expandByPoint(point.fromBufferAttribute(p, v))
    }
    ordered.push({ box: box.expandByScalar(margin), start, end: cursor })
  }
  bands.set(g, ordered)
  return mesh
}

// A river strip can be 400 metres wide but only 16 or 32 deep. Its
// bounding sphere often intersects the camera even when all its vertices
// are behind it. Terrain, forest and meadow batches use world coordinates.
// Keep the independent layers for the sun, reflection and main view.
export class PatchCull {
  private readonly volume = new T.Frustum()
  private readonly matrix = new T.Matrix4()
  private readonly cache = new WeakMap<T.Mesh, { box: T.Box3; mask: number }>()
  private pass = 0
  private readonly update = (node: T.Object3D) => {
    if (!(node instanceof T.Mesh)) return
    let patch = this.cache.get(node)
    if (!patch) {
      const g = node.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      const box = g.boundingBox!.clone()
      const expansion = node.userData.crownWidth || 1.25
      // World-space wind, movement at the player's feet, and rotating
      // far crowns are vertex shader displacements outside the raw bounds.
      box.expandByVector(new T.Vector3(expansion, 1.25, expansion))
      this.cache.set(node, (patch = { box, mask: node.layers.mask }))
    }
    if (!(patch.mask & (1 << this.pass))) return
    if (!this.volume.intersectsBox(patch.box)) {
      node.layers.disable(this.pass)
      return
    }
    const range = bands.get(node.geometry)
    if (range) {
      let a = 0,
        b = range.length - 1
      while (a <= b && !this.volume.intersectsBox(range[a].box)) a++
      if (a > b) {
        node.layers.disable(this.pass)
        return
      }
      while (b > a && !this.volume.intersectsBox(range[b].box)) b--
      node.geometry.setDrawRange(range[a].start, range[b].end - range[a].start)
    }
    node.layers.enable(this.pass)
  }
  select(cam: T.Camera, pass: 0 | 1 | 2, bank: T.Group, forest: T.Group) {
    this.pass = pass
    cam.updateMatrixWorld()
    this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this.volume.setFromProjectionMatrix(this.matrix)
    bank.traverse(this.update)
    forest.traverse(this.update)
  }
}
