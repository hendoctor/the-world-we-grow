// V7 environment, legal notices and branding match 7bf321eaac31743f87a4d5849c8ce2e1d112b649.
// The menu and score are from f150845. Fonts and Rapier come from the locked packages.
// An asset change requires reviewing both the bytes and the applicable rights.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import path from 'node:path'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

const assets = {
  // Original menu capture and studio score from release f150845eba4b32f81102198c92f8b8d1d63c8cf1.
  // Bind the manifest and supporting credits separately from the checks it supplies.
  'old-culvert/audio/01-creek-remembers-forest-walk.m4a': 'ce10def7ba2c65d7805171b80e4acd0b635d573450c065acbf2ba386be33535b',
  'old-culvert/audio/01-creek-remembers-forest-walk.ogg': 'b0df9be23e503780d877de2a5866b684d6d1772c64b5926508c3300c92236318',
  'old-culvert/audio/02-under-alder-and-rain.m4a': '89a0caff778fda2fc57dd31537fe1a2ddebb65a18ca6968933cc2d5d22b47a5c',
  'old-culvert/audio/02-under-alder-and-rain.ogg': 'c4b770ddda99c7f352ffeb91977ec4c1321b1181e239a02e06484feaea455570',
  'old-culvert/audio/03-threads-beneath-the-stones.m4a': 'e8dc5571e8eed2f79f0fdae22a4db1618c510be4420040ded48e13062833b310',
  'old-culvert/audio/03-threads-beneath-the-stones.ogg': '8cf0a59958f6c460e568b042614c7d1cf12227e04c88779c07f31e4d5db2282d',
  'old-culvert/audio/04-the-valley-drinks-again.m4a': 'f6404cf6aed0c4401da49c0268d7cb0be386381f79608d86cbc0b6953a5db637',
  'old-culvert/audio/04-the-valley-drinks-again.ogg': '7fe9d24b21e967ae0a84c05bff0ba4a3a1c046acd4e04ef7a23c0da1b8a11e9b',
  'old-culvert/audio/05-the-forest-opens.m4a': '3e5afa61a8a64d5a24ab33a4ca0dc8e39c44e31c6d206aec8a7d7b711a27c384',
  'old-culvert/audio/05-the-forest-opens.ogg': '53b29467e5de6a0c28982dbeb1bbfd3d82974daf3b97176265683be6c75a39b2',
  'old-culvert/manifest.json': '56896a7c306f26feac77ddee52fe1de96eb60b96cb99c8720de2532796741b2f',
  'old-culvert/menu-mobile.mp4': '4a4f0a4eb681299e021327e3d6977892047f7cd02d8de4ad096697d14dc6ce58',
  'old-culvert/menu.mp4': '615f6377bd073f24b84cc0137e8fe1a9c60116fd81fe17d7160f081ba4cd8daa',
  'old-culvert/poster-mobile.jpg': '6d9358357ed2b7bcd2807832ee65c9b4c15436195b5a4d7cc82605e1134431c7',
  'old-culvert/poster.jpg': '10cf2e68db8e0418093a5d24f59e68102849a131e85665d48960d4838909b3a8',
  'old-culvert/provenance.txt': '726fffb025873d527710390473960347c108a19a873677928a2e6bbb97530607',
  'licenses/cormorant-garamond.txt': '732f37009943e7f4378cf37113c9bcc4716af002a8583511aa91ed5d37683e73',
  'licenses/dm-sans.txt': '6fbd040a29c2037a765dfb9f2561e9965b5c95c6dcb5dce516089d63d5f17af7',
  'licenses/materials.txt': 'b596d404ee99e02e6342ebe918a435f2807ba233e84c364419702c0791968e9e',
  'licenses/rapier.txt': '4c05555705e3efde601fb1252ae48f1d63992af8a8fb8947745b7fa834e8f519',
  'licenses/three.txt': 'bfe119ea4fd413f5f7ca3fcd63adb0c4a073ed39daa2fe7d3e6b769e21272601',
  'materials/afternoon.bin': '93afee4f97b2cd0e6c2a5a3bcd88d296766ba8be6145f225cf4a91f3084c3235',
  'materials/bounce.bin': 'a16e4a0d0c8b5d12f4416570e5f67ef32886b6fcf6bc4db776f6715d72eb22c9',
  'materials/brown_mud_03_diff.webp': '7cc50e46fa1cc88dd5f47270c051eeaea836229ed88cf78971b4273fc298487f',
  'materials/brown_mud_03_nor_gl.webp': '3df1bd719d194ad804e8b06df7aa4235c02b642b202abb2607e7f61f9c7c2aa6',
  'materials/canopy.webp': '59bc0774fa059c64f03cb8d4016cb387e9454bd4d09b3d91750aedbd98aefa4f',
  'materials/current.bin': '0094ac6935bd7ff39bc9daa93f28d893f1378670d1fb0744363da583689b31eb',
  'materials/distressed_painted_planks.webp':
    'b5a4ab76a108aedbfc4aa91ef22674974a8b2f1703005c5196ded6d455761854',
  'materials/dry_river_pebbles.webp': 'afb662c606237960bc739d7709d7a70525c3d5a635fc3350588dda1051b3beaf',
  'materials/dry_river_pebbles_normal.webp':
    '93109491655f3854f07132af59ce4456527ecef234fc8440220c0dc9f61f65b5',
  'materials/forest_ground_04.webp': '21a62355e17122955bbb32ba6a6edcbde44cebf69ee0d06d6298f672707030f5',
  'materials/grass_path_2_diff.webp': '3603223d8f9a76f2665050279a8a657df71d75c3e0c3196c45adb95e2d94fed9',
  'materials/mossy_rock_diff.webp': '24094921648ee0c7d6be48afe5363024c68f4c2e4d08ddc11fa40eebc16fd1b6',
  'materials/mossy_rock_nor_gl.webp': '6ecdccaf0bab1a447f7ffe249737aa082d65cfbc629aee8ca3b82fbc8bc3de24',
  'materials/pine_bark_diff.webp': '55f03f0a25ff4e23f1f2210a7615cf91bd9233c98c057dcc5ea16d558ca5e750',
  'materials/pine_bark_nor_gl.webp': '08b82dc4ca5c2bbc9dd03d54203cf6de81decadbfc56f96fdedb6c51bd16d9b9',
  'materials/weathered_planks.webp': 'dd78299c6bde39050d31dbb1b041b1651575df5c3d0293039e44ff53ebfe48ce',
  'materials/weathered_planks_normal.webp':
    'd24ea7257735845bf37da2b63769362e90c969a4ee3daefdcd10891c1c7547e6',
  'rootedai.png': '43fedc12ca28590ed387106f5ea1bb6e63d4507bd6eced3835eee1ae1b3b4152',
  'sprig.svg': '96ae9ef97b4bd6a27df290e052adb756faa9ec3fe1bd6c6f11e941d81660426e',
  'assets/cormorant-garamond-latin-wght-normal.woff2':
    'd80df8ff5aecd299a61549f9e29ab1ed0b9b05f4ea71d50fe978e07d5240b235',
  'assets/dm-sans-latin-wght-normal.woff2':
    '9fea608a947e67020c33cad9a6fe3d60c54119dfb8cff87768a8117a15ed7543',
  'assets/rapier.bin': 'db0b0ac357ae581d89134fd4ac0ff9a4c344d746fb1e6a14f2f98a3eb2714739',
}

export function validateGameAssets(root, files) {
  const found = new Set()
  for (const [file, bytes] of files) {
    const name = path.relative(root, file).split(path.sep).join('/')
    if (name === 'index.html' || /^assets\/(?:index|three|rapier)-[\w-]+\.(?:js|css)$/.test(name)) continue
    // Hashes in generated filenames can change across bundler platforms.
    // Require an exact digest of the actual third-party asset either way.
    const key = name.replace(
      /^(assets\/(?:rapier|dm-sans-latin-wght-normal|cormorant-garamond-latin-wght-normal))-[\w-]+(\.(?:woff2|bin))$/,
      '$1$2',
    )
    assert(Object.hasOwn(assets, key), 'Missing provenance for ' + name)
    assert(!found.has(key), 'Duplicate static asset ' + key)
    assert.equal(digest(bytes), assets[key], 'Content changed for ' + key)
    found.add(key)
  }
  for (const key of Object.keys(assets)) assert(found.has(key), 'Missing required asset ' + key)
}
