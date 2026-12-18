export function createCreekAudio(options?: { context?: AudioContext; destination?: AudioNode }): {
  preload: () => Promise<void>
  start: () => Promise<void>
  setPan: (v: number) => void
  setFlow: (v: number) => void
  setVolume: (v: number) => void
  setShelter: (v: number) => void
  stop: () => void
  dispose: () => void | Promise<void>
}
