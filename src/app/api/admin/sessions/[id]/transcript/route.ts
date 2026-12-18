import { requireAdmin } from '@/lib/auth/admin'
import { errorResponse } from '@/lib/http'
import { userClient } from '@/lib/supabase/server'
import { rpc } from '@/lib/supabase/service'
import { buildTranscriptPdf, transcriptFileName } from '@/lib/transcriptPdf'
import type { SessionMessage, UsageSession } from '@/lib/types'

/** Transcript download for admins: plain text, or `?format=pdf` for a PDF file. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin({ permission: 'view_transcripts' })
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 })
    const supabase = await userClient()
    const { data: s } = await supabase.from('usage_sessions').select('*').eq('id', id).maybeSingle<UsageSession>()
    if (!s) return new Response('Not found', { status: 404 })
    const { data: p } = await supabase.from('profiles').select('full_name').eq('id', s.user_id).single()
    const { data: msgs } = await supabase.from('session_messages').select('*').eq('usage_session_id', id).order('seq').limit(5000).returns<SessionMessage[]>()
    await rpc('log_transcript_view', { p_actor: admin.id, p_usage: id }).catch(() => undefined)
    if (new URL(req.url).searchParams.get('format') === 'pdf') {
      const pdf = await buildTranscriptPdf(s, p?.full_name ?? 'Candidate', msgs ?? [])
      const name = transcriptFileName(s)
      const body = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer
      return new Response(body, {
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          'cache-control': 'no-store'
        }
      })
    }
    const lines = [
      `${s.title || (s.kind === 'mock' ? 'Mock interview' : 'Live session')} — ${p?.full_name ?? ''}`,
      `Started ${s.started_at}${s.ended_at ? `, ended ${s.ended_at}` : ''}`,
      ''
    ]
    for (const m of msgs ?? []) {
      if (m.type === 'transcript') lines.push(`[${m.at}] ${m.speaker === 'you' ? 'Candidate' : 'Interviewer'}: ${m.text}`)
      else lines.push(`[${m.at}] AI answer${m.question ? ` to "${m.question}"` : ''}:\n${m.text}\n`)
    }
    return new Response(lines.join('\n'), {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': `attachment; filename="session-${id.slice(0, 8)}.txt"`,
        'cache-control': 'no-store'
      }
    })
  } catch (err) {
    return errorResponse(err)
  }
}
