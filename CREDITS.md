# Credits and usage rights

## The game

The World We Grow uses original procedural characters, animal models, terrain, structures, gameplay and interface artwork. The two playable characters use original procedural geometry and animation. The creek, wind, nonverbal character voices, movement and wildlife sounds are synthesized in the browser using Web Audio. The original forest soundtrack was composed and rendered locally with procedural acoustic-style instruments; these are synthesized emulations, not live performances. The game includes no third-party music recordings or character models.

The respective owners retain rights in the original game, code and artwork. Publication of this source does not grant a general open-source license. GitHub’s terms and the individual third-party licenses below continue to apply.

The silent menu landscape film is an original capture of the v7 initial world with the finished original guardians appearing in the distance. Soundtrack and capture provenance, exact asset hashes and usage details are in [Old Culvert provenance](public/old-culvert/provenance.txt), [the media manifest](public/old-culvert/manifest.json) and [the integration handoff](docs/old-culvert-audio.md). No external reference footage or audio is included.

## RootedAI

The [RootedAI badge](public/rootedai.png) is the original artwork supplied for this game. Rights to the badge and brand remain with their owner. Inclusion here does not grant permission to reuse the logo or imply endorsement. The game loads the [RootedAI website](https://rootedai.tech/) only when a player activates the badge.

## Materials and lighting

Surface textures, plant scans and the sky input come from [Poly Haven under CC0](https://polyhaven.com/license). The [material credits](public/licenses/materials.txt) list the creators, asset links and conversions. The foliage atlas combines plant inputs with original brushwork. The world also includes locally generated lighting and creek data.

## Runtime dependencies

| Component | License and notice |
| --- | --- |
| Three.js | [MIT](public/licenses/three.txt) |
| Rapier 3D | [Apache License 2.0](public/licenses/rapier.txt) |
| Cormorant Garamond | [SIL Open Font License 1.1](public/licenses/cormorant-garamond.txt) |
| DM Sans | [SIL Open Font License 1.1](public/licenses/dm-sans.txt) |

The production build extracts the original Rapier WebAssembly binary from the locked compatibility package and replaces the inline decoder with a same-origin asset fetch. The binary itself stays unchanged. Fonts are installed from Fontsource and bundled locally. Keep the accompanying notices with distributed builds.
