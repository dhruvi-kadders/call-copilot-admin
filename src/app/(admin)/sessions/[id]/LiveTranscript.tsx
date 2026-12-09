'use client'
import { useEffect, useRef, useState } from 'react'
import { browserClient } from '@/lib/supabase/browser'
import type { SessionMessage } from '@/lib/types'
import { Markdown, startsWithQuestion } from '@/components/Markdown'

const time = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(iso))

/** Transcript + AI answers. While the session is live, new rows stream in via Supabase Realtime. */
/** `showAnswers: false` (mock interviews) shows only the transcript, full width. */
export function LiveTranscript({ usageId, initial, live, showAnswers = true }: { usageId: string; initial: SessionMessage[]; live: boolean; showAnswers?: boolean }) {
  const [messages, setMessages] = useState(initial)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!live) return
    const supabase = browserClient()
    const channel = supabase
      .channel(`session-${usageId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_messages', filter: `usage_session_id=eq.${usageId}` }, (payload) => {
        const row = payload.new as SessionMessage
        setMessages((prev) => (prev.some((m) => m.seq === row.seq) ? prev : [...prev, row].sort((a, b) => a.seq - b.seq)))
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [usageId, live])

  useEffect(() => {
    if (live) endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, live])

  const transcript = messages.filter((m) => m.type === 'transcript')
  const answers = messages.filter((m) => m.type === 'answer')

  return (
    <div className={showAnswers ? 'session-layout' : 'session-single'}>
      <section className="card" aria-label="Transcript">
        <div className="card-head"><h2>Transcript</h2><span className="muted">{transcript.length} lines</span></div>
        <div className="transcript" aria-live={live ? 'polite' : undefined}>
          {transcript.length === 0 && <p className="empty">{live ? 'Waiting for the conversation…' : 'No transcript was saved.'}</p>}
          {transcript.map((m) => (
            <div key={m.seq} className={`line ${m.speaker === 'you' ? 'you' : ''}`}>
              <div className="meta">{m.speaker === 'you' ? 'Candidate' : 'Interviewer'} · {time(m.at)}</div>
              {m.text}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      </section>
      {showAnswers && (
      <section className="card" aria-label="AI answers">
        <div className="card-head"><h2>AI answers</h2><span className="muted">{answers.length}</span></div>
        <div className="answers">
          {answers.length === 0 && <p className="empty">No AI answers.</p>}
          {answers.map((m) => (
            <article key={m.seq} className="answer">
              <div className="meta muted" style={{ fontSize: 12 }}>{time(m.at)}</div>
              {m.question && !startsWithQuestion(m.text) && <div className="q">{m.question}</div>}
              <div className="a"><Markdown text={m.text} /></div>
            </article>
          ))}
        </div>
      </section>
      )}
    </div>
  )
}
