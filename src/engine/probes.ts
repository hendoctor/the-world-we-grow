import * as T from 'three'

// Linear interpolation in log / square-root encoding keeps the small
// volumes compact without reducing the scene itself to eight-bit lighting.
async function bytes(path: string, size: number) {
  const response = await fetch('/materials/' + path + '.bin')
  if (!response.ok) throw new Error('Could not load the afternoon light. Reload to try again.')
  const data = new Uint8Array(await response.arrayBuffer())
  if (data.length !== size) throw new Error('Incomplete light data. Reload to try again.')
  return data
}

export async function probes() {
  const landSize = 80 * 344 * 6 * 4,
    roomSize = 32 * 24 * 18 * 16
  const [vault, cache, waves] = await Promise.all([
    bytes('afternoon', 512 * 160 * 3),
    bytes('bounce', landSize + roomSize),
    bytes('current', 256 * 256 * 4),
  ])
  const ripples = new T.DataTexture(waves, 256, 256, T.RGBAFormat)
  ripples.wrapS = ripples.wrapT = T.RepeatWrapping
  ripples.magFilter = T.LinearFilter
  ripples.minFilter = T.LinearMipMapLinearFilter
  ripples.generateMipmaps = true
  ripples.needsUpdate = true
  // Expand the packed sky into a sized RGBA8 texture for immutable WebGL2 storage.
  const rgba = new Uint8Array(512 * 160 * 4)
  for (let i = 0; i < 512 * 160; i++) {
    rgba[4 * i] = vault[3 * i]
    rgba[4 * i + 1] = vault[3 * i + 1]
    rgba[4 * i + 2] = vault[3 * i + 2]
    rgba[4 * i + 3] = 255
  }
  const env = new T.DataTexture(rgba, 512, 160, T.RGBAFormat)
  env.wrapS = T.RepeatWrapping
  env.magFilter = env.minFilter = T.LinearFilter
  env.needsUpdate = true
  function volume(src: Uint8Array, w: number, h: number, d: number) {
    const texture = new T.Data3DTexture(src, w, h, d)
    texture.format = T.RGBAFormat
    texture.magFilter = texture.minFilter = T.LinearFilter
    texture.needsUpdate = true
    return texture
  }
  return {
    dome: { value: env },
    waveMap: { value: ripples },
    watershed: { value: volume(cache.subarray(0, landSize), 80, 344, 6) },
    windowRoom: { value: volume(cache.subarray(landSize), 32, 24, 72) },
  }
}
