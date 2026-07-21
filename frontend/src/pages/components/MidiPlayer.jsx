import { useState, useEffect, useRef } from 'react'
import * as Tone from 'tone'
import { Midi } from '@tonejs/midi'

export default function MidiPlayer({ midiUrl }) {
  const [isLoaded, setIsLoaded] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [error, setError] = useState(null)
  const samplerRef = useRef(null)

  useEffect(() => {
    if (!midiUrl) return

    let cancelled = false

    async function loadMidi() {
      setIsLoaded(false)
      setError(null)

      try {
        // Load the sampler with real piano samples
        const sampler = new Tone.Sampler({
          urls: {
            C4: 'C4.mp3',
            'D#4': 'Ds4.mp3',
            'F#4': 'Fs4.mp3',
            A4: 'A4.mp3',
          },
          release: 1,
          baseUrl: 'https://tonejs.github.io/audio/salamander/',
          onload: async () => {
            if (cancelled) return

            try {

              const midi = await Midi.fromUrl(midiUrl)

              Tone.Transport.cancel()
              Tone.Transport.stop()

              midi.tracks.forEach((track) => {
                track.notes.forEach((note) => {
                  Tone.Transport.schedule((time) => {
                    sampler.triggerAttackRelease(
                      note.name,
                      note.duration,
                      time,
                      note.velocity
                    )
                  }, note.time)
                })
              })

              const duration = midi.duration
              Tone.Transport.schedule(() => {
                Tone.Transport.stop()
                if (!cancelled) setIsPlaying(false)
              }, duration)

              samplerRef.current = sampler
              if (!cancelled) setIsLoaded(true)

            } catch (err) {
              if (!cancelled) setError('Failed to parse MIDI file.')
            }
          }
        }).toDestination()

      } catch (err) {
        if (!cancelled) setError('Failed to load audio samples.')
      }
    }

    loadMidi()

    return () => {
      cancelled = true
      Tone.Transport.cancel()
      Tone.Transport.stop()
      if (samplerRef.current) {
        samplerRef.current.dispose()
        samplerRef.current = null
      }
    }
  }, [midiUrl])

  async function handlePlay() {
    await Tone.start()
    Tone.Transport.start()
    setIsPlaying(true)
  }

  function handlePause() {
    Tone.Transport.pause()
    setIsPlaying(false)
  }

  function handleStop() {
    Tone.Transport.stop()
    Tone.Transport.position = 0
    setIsPlaying(false)
  }

  if (error) {
    return (
      <div style={{ color: '#dc2626', fontSize: 14, padding: '12px 0' }}>
        {error}
      </div>
    )
  }

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      padding: '16px 0',
    }}>
      {!isLoaded ? (
        <span style={{ fontSize: 13, color: '#94a3b8' }}>
          Loading piano samples…
        </span>
      ) : (
        <>
          {!isPlaying ? (
            <button onClick={handlePlay} style={btnStyle('#6c63ff')}>
              ▶ Play
            </button>
          ) : (
            <button onClick={handlePause} style={btnStyle('#6c63ff')}>
              ⏸ Pause
            </button>
          )}
          <button onClick={handleStop} style={btnStyle('#475569')}>
            ⏹ Stop
          </button>
        </>
      )}
    </div>
  )
}

function btnStyle(color) {
  return {
    background: color,
    color: '#fff',
    border: 'none',
    borderRadius: 8,
    padding: '10px 20px',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
  }
}