import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

export async function artifact(root) {
  const files = new Map(),
    hash = createHash('sha256')
  let bytes = 0, optionalBytes = 0
  for (const entity of await readdir(root, { withFileTypes: true, recursive: true })) {
    if (entity.isDirectory()) continue
    assert(entity.isFile(), 'Only regular static files can be shipped')
    const file = path.join(entity.parentPath, entity.name)
    const relative = path.relative(root, file).split(path.sep).join('/')
    const optional = relative.startsWith('old-culvert/')
    assert(
      file === path.join(root, 'rootedai.png') || /\.(html|js|css|woff2|webp|svg|txt|bin)$/.test(file)
        || (optional && /\.(mp4|jpg|ogg|m4a|json)$/.test(file)),
      'Unexpected file ' + entity.name,
    )
    files.set(file, await readFile(file))
  }
  for (const file of [...files.keys()].sort()) {
    const data = files.get(file)
    const name = path.relative(root, file).split(path.sep).join('/')
    hash.update(name + '\0' + data.length + '\0').update(data)
    bytes += data.length
    if (name.startsWith('old-culvert/')) optionalBytes += data.length
  }
  const html = files.get(path.join(root, 'index.html')).toString()
  assert(html.includes('<title>The World We Grow</title>'))
  assert(!/\b(?:href|src)="(?:https?:)?\/\//i.test(html), 'External assets in the entry document')
  for (const name of ['three', 'dm-sans', 'cormorant-garamond', 'materials']) {
    assert(files.get(path.join(root, 'licenses', name + '.txt'))?.length > 200)
  }
  // Keep the game budget unchanged. Only the supplied original logo is additional.
  const badge = files.get(path.join(root, 'rootedai.png'))
  if (badge) {
    assert.equal(
      createHash('sha256').update(badge).digest('hex'),
      '43fedc12ca28590ed387106f5ea1bb6e63d4507bd6eced3835eee1ae1b3b4152',
    )
  }
  assert.equal((html.match(/src="\/rootedai\.png"/g) ?? []).length, badge ? 2 : 0)
  // Optional films/music are gesture/deferred resources, outside the unchanged
  // core budget. Every shipped byte must be in the reviewed, bounded manifest.
  if (optionalBytes) {
    assert(optionalBytes < 20 * 1024 * 1024, 'Optional soundtrack/media budget exceeded')
    const manifestPath = path.join(root, 'old-culvert', 'manifest.json')
    const manifest = JSON.parse(files.get(manifestPath)?.toString() ?? 'null')
    assert(manifest?.revision === 3 && Array.isArray(manifest.files), 'Missing optional media manifest')
    const expected = new Map(manifest.files.map(row => [row.file, row]))
    assert.equal(expected.size, manifest.files.length, 'Duplicate media entry')
    for (const [file, data] of files) {
      const name = path.relative(root, file).split(path.sep).join('/')
      if (!name.startsWith('old-culvert/') || file === manifestPath) continue
      const row = expected.get(name)
      assert(row && !name.includes('..'), 'Unreviewed optional asset ' + name)
      assert.equal(row.bytes, data.length, 'Changed media size ' + name)
      assert.equal(row.sha256, createHash('sha256').update(data).digest('hex'), 'Changed media ' + name)
      expected.delete(name)
    }
    assert.equal(expected.size, 0, 'Missing reviewed optional assets')
  }
  const coreBytes = bytes - (badge?.length ?? 0) - optionalBytes
  assert(coreBytes < 8 * 1024 * 1024, 'Static core budget exceeded')
  return { files, version: { sha256: hash.digest('hex'), bytes, coreBytes, optionalBytes, count: files.size } }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version, files } = await artifact(path.resolve('dist'))
  assert(files.get(path.resolve('dist', 'licenses/rapier.txt'))?.length > 200)
  assert(
    [...files.keys()].some((key) => /^rapier-[\w-]+\.bin$/.test(path.basename(key))),
    'Missing physics binary',
  )
  const { validateGameAssets } = await import('./provenance.mjs')
  validateGameAssets(path.resolve('dist'), files)
  console.log(JSON.stringify(version, null, 2))
}
