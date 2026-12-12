import { Mic, Square, Wand2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SAMPLE_TRANSCRIPT } from '@/data/api'
import { cn } from '@/lib/utils'

/* Minimal typing for the browser speech API, which TypeScript does not ship */
interface SpeechResultEvent {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}
interface Recognizer {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SpeechResultEvent) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
  stop(): void
}
type RecognizerCtor = new () => Recognizer

function getRecognizer(): RecognizerCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognizerCtor; webkitSpeechRecognition?: RecognizerCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

type State = 'listening' | 'sample' | 'done'

/**
 * Talk and the form fills itself in. Uses the browser's speech recognition
 * where it exists, and plays a sample transcript where it does not, so the
 * demo works on any machine.
 */
export function VoiceCapture({ onUse, onClose }: { onUse: (transcript: string) => void; onClose: () => void }) {
  const [state, setState] = useState<State>('listening')
  const [text, setText] = useState('')
  const rec = useRef<Recognizer | null>(null)
  const timer = useRef<number | null>(null)
  const Ctor = getRecognizer()

  useEffect(() => {
    if (!Ctor) {
      startSample()
      return stopAll
    }
    const r = new Ctor()
    r.lang = 'en-US'
    r.continuous = true
    r.interimResults = true
    let finalText = ''
    r.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) finalText += `${res[0].transcript} `
        else interim += res[0].transcript
      }
      setText((finalText + interim).trim())
    }
    r.onend = () => setState((s) => (s === 'listening' ? 'done' : s))
    r.onerror = () => startSample()
    rec.current = r
    try {
      r.start()
    } catch {
      startSample()
    }
    return stopAll
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function stopAll() {
    rec.current?.stop()
    if (timer.current) window.clearInterval(timer.current)
  }

  function startSample() {
    rec.current?.stop()
    rec.current = null
    setState('sample')
    const words = SAMPLE_TRANSCRIPT.split(' ')
    let n = 0
    if (timer.current) window.clearInterval(timer.current)
    timer.current = window.setInterval(() => {
      n++
      setText(words.slice(0, n).join(' '))
      if (n >= words.length) {
        if (timer.current) window.clearInterval(timer.current)
        setState('done')
      }
    }, 70)
  }

  const live = state !== 'done'
  return (
    <div className="grid gap-3 rounded-xl border border-div-blue/40 bg-div-blue/5 p-3" aria-live="polite">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span
          className={cn(
            'flex size-7 items-center justify-center rounded-full bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
            live && 'animate-pulse',
          )}
        >
          <Mic className="size-4" aria-hidden />
        </span>
        {state === 'listening'
          ? 'Listening. Say what is wrong, where, how bad and who should take it.'
          : state === 'sample'
            ? 'Playing a sample, this browser has no microphone access'
            : 'Got it'}
      </div>
      <p className={cn('min-h-12 text-sm', !text && 'text-muted-foreground')}>{text || 'Start talking...'}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        {state === 'listening' && (
          <Button type="button" variant="outline" size="sm" onClick={() => rec.current?.stop()}>
            <Square /> Stop
          </Button>
        )}
        {state === 'listening' && !text && (
          <Button type="button" variant="outline" size="sm" onClick={startSample}>
            Play a sample
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" disabled={!text.trim() || state === 'sample'} onClick={() => onUse(text)}>
          <Wand2 /> Fill the form
        </Button>
      </div>
    </div>
  )
}
