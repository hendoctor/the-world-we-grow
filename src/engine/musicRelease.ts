import type { MusicCue } from './music'

// Original locally composed revision 3. Each compressed container includes
// 250 ms periodic guards; music.ts extracts exactly 3,456,000 frames at 48 kHz.
const cue = (id: string, context: MusicCue['context']): MusicCue => ({
  id, context, loopSeconds: 72, barSeconds: 2, fadeSeconds: 8, guardSeconds: .25,
  sources: [
    { url: '/old-culvert/audio/' + id + '.ogg', type: 'audio/ogg; codecs="opus"' },
    { url: '/old-culvert/audio/' + id + '.m4a', type: 'audio/mp4; codecs="mp4a.40.2"' },
  ],
})
export const musicCues: readonly MusicCue[] = [
  cue('01-creek-remembers-forest-walk', 'exploration'),
  cue('02-under-alder-and-rain', 'discovery'),
  cue('03-threads-beneath-the-stones', 'challenge'),
  cue('04-the-valley-drinks-again', 'restoration'),
  cue('05-the-forest-opens', 'menu'),
]
