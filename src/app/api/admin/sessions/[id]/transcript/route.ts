import { requireAdmin } from '@/lib/auth/admin'
import { errorResponse } from '@/lib/http'
import { userClient } from '@/lib/supabase/server'
import type { SessionMessage, UsageSession } from '@/lib/types'

/** Plain-text transcript download for admins. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin({ permission: 'view_transcripts' })
    const { id } = await params
    const supabase = await userClient()
    const { data: s } = await supabase.from('usage_sessions').select('*').eq('id', id).maybeSingle<UsageSession>()
    if (!s) return new Response('Not found', { status: 404 })
    const { data: p } = await supabase.from('profiles').select('full_name').eq('id', s.user_id).single()
    const { data: msgs } = await supabase.from('session_messages').select('*').eq('usage_session_id', id).order('seq').returns<SessionMessage[]>()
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
