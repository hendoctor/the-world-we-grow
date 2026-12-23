import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { validateGameAssets } from '../tools/provenance.mjs'

const root = path.resolve('public')
const asset = (key) => path.join(root, key)
test('badge, material and licence changes require a provenance review', () => {
  for (const name of [
    'rootedai.png',
    'old-culvert/manifest.json',
    'old-culvert/menu-mobile.mp4',
    'old-culvert/provenance.txt',
    'old-culvert/audio/05-the-forest-opens.ogg',
    'materials/afternoon.bin',
    'materials/current.bin',
    'materials/bounce.bin',
    'materials/pine_bark_diff.webp',
    'licenses/materials.txt',
  ]) {
    const bytes = readFileSync(asset(name))
    const files = new Map([[asset(name), bytes]])
    // Accept the inspected bytes and fail closed on missing siblings.
    assert.throws(() => validateGameAssets(root, files), /Missing required asset/)
    bytes[0] ^= 1
    assert.throws(() => validateGameAssets(root, files), /Content changed/)
  }
  assert.throws(
    () => validateGameAssets(root, new Map([[asset('materials/extra.webp'), Buffer.from('x')]])),
    /Missing provenance/,
  )
  assert.throws(
    () => validateGameAssets(root, new Map([[asset('assets/rapier-ref.bin'), Buffer.from('x')]])),
    /Content changed/,
  )
})
