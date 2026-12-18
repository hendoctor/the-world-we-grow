import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { materials, selectSurfacePath } from '../src/engine/material'
import { SunCasters } from '../src/engine/sunCasters'
import { Photography } from '../src/engine/photography'
import type { Lighting } from '../src/engine/lighting'

test('The low sun uses the leaf mask and wind, then restores every ordinary material, even on failure', () => {
  const l = { depthPass: { value: 1 } } as Lighting
  const m = materials(l)
  const table = new SunCasters(m)
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera()
  camera.layers.set(1)
  const add = (material: T.Material | T.Material[]) => {
    const node = new T.Mesh(new T.BoxGeometry(), material)
    scene.add(node)
    node.layers.enable(1)
    return node
  }
  const leaf = add(m.leaf),
    tree = add(m.canopy),
    bark = add(m.stem),
    rock = add(m.stone)
  const mixed = add([m.glow, m.plank]),
    ignored = add(m.leaf),
    hidden = add(m.plain),
    other = add(new T.MeshBasicMaterial())
  ignored.layers.disable(1)
  hidden.visible = false
  const originals = scene.children.map((o) => (o as T.Mesh).material)
  const renderer = (fail = false) =>
    ({
      render() {
        const mat = leaf.material as T.ShaderMaterial
        assert.equal(mat.colorWrite, false)
        assert.equal(mat.vertexShader, m.leaf.vertexShader)
        assert.equal(mat.uniforms, l)
        assert.equal(tree.material, mat)
        assert.notEqual(rock.material, m.stone)
        assert.equal((rock.material as T.Material).colorWrite, false)
        assert.equal((bark.material as T.ShaderMaterial).defines.BARK, 1)
        assert.notEqual(rock.material, bark.material)
        assert.equal(ignored.material, m.leaf)
        assert.equal(hidden.material, m.plain)
        assert.equal(other.material, originals[7])
        assert.equal(mixed.material, originals[4])
        if (fail) throw Error('interrupted')
      },
    }) as unknown as T.WebGLRenderer
  for (const efficient of [true, false, true]) {
    selectSurfacePath(m, efficient)
    assert.throws(() => table.draw(renderer(true), scene, camera), /interrupted/)
    scene.children.forEach((o, i) => assert.equal((o as T.Mesh).material, originals[i]))
    table.draw(renderer(), scene, camera)
    scene.children.forEach((o, i) => assert.equal((o as T.Mesh).material, originals[i]))
    table.dispose()
  }
})

test('Water keeps its flow field on quiet frames and uses the full contact shader on the very first ring', () => {
  const l = { fp: { value: 1 }, rippleCount: { value: 0 }, reachFlow: { value: {} } } as unknown as Lighting
  const camera = new T.PerspectiveCamera()
  const p = new Photography(l)
  const prepared = new Set<T.Mesh>()
  let last: T.ShaderMaterial
  const renderer = {
    compile(mesh: T.Mesh) {
      prepared.add(mesh)
    },
    render(mesh: T.Mesh) {
      last = mesh.material as T.ShaderMaterial
      assert.equal(last.uniforms.reachFlow, l.reachFlow)
    },
  } as unknown as T.WebGLRenderer
  function result() {
    p.output(renderer, camera)
    return last
  }
  p.prepareContacts(renderer, camera)
  assert.equal(prepared.size, 2)
  for (const tier of ['software', 'light'] as const) {
    p.resize(381, 214, tier)
    const quiet = result()
    assert.equal(quiet.defines.QUIET, 1)
    l.rippleCount.value = 1
    const wet = result()
    assert(!wet.defines.QUIET)
    assert.notEqual(wet, quiet)
    assert.equal(wet.uniforms, quiet.uniforms)
    l.rippleCount.value = 5
    assert.equal(result(), wet)
    l.rippleCount.value = 0
    assert.equal(result(), quiet)
    p.extended = true
    const full = result()
    assert(!full.defines.QUIET)
    assert.notEqual(full, wet)
    p.extended = false
    p.resize(381, 214, 'balanced')
    assert.equal(result(), full)
  }
  let released = 0
  for (const mesh of prepared) (mesh.material as T.Material).addEventListener('dispose', () => released++)
  p.releaseContext()
  assert.equal(released, 2)
})
