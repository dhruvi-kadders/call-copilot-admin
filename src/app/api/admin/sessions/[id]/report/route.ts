import { requireAdmin } from '@/lib/auth/admin'
import { errorResponse } from '@/lib/http'
import { buildReportHtml, reportModel } from '@/lib/mockReportHtml'
import { userClient } from '@/lib/supabase/server'
import { rpc } from '@/lib/supabase/service'
import type { SessionMessage, UsageSession } from '@/lib/types'

// Shown on screen only: the browser's print dialog saves it as a PDF, laid out like the desktop's.
const HEAD = `<style>
  .bar-top { position: sticky; top: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; margin: -0px 0 16px; background: #18181b; color: #fff; font-size: 13px; }
  .bar-top button { height: 32px; padding: 0 14px; border: 0; border-radius: 8px; background: #15803d; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  .page { max-width: 820px; margin: 0 auto; padding: 0 24px 32px; }
  @media print { .bar-top { display: none; } .page { max-width: none; padding: 0; } }
</style>`
const SCRIPT = `<script>
  document.querySelectorAll('time[data-ts]').forEach(function (t) { t.textContent = new Date(Number(t.getAttribute('data-ts'))).toLocaleString(); });
  document.getElementById('save').addEventListener('click', function () { window.print(); });
  window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });
</script>`

/** The mock-interview report as the desktop exports it; opens the print dialog to save as PDF. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin({ permission: 'view_transcripts' })
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 })
    const supabase = await userClient()
    const { data: s } = await supabase.from('usage_sessions').select('*').eq('id', id).maybeSingle<UsageSession>()
    if (!s || s.kind !== 'mock') return new Response('Not found', { status: 404 })
    const [{ data: p }, { data: msgs }] = await Promise.all([
      supabase.from('profiles').select('full_name').eq('id', s.user_id).single(),
      supabase.from('session_messages').select('*').eq('usage_session_id', id).order('seq').limit(5000).returns<SessionMessage[]>()
    ])
    const model = reportModel(s, msgs ?? [])
    if (!model) return new Response('This interview has no report yet.', { status: 404 })
    await rpc('log_transcript_view', { p_actor: admin.id, p_usage: id }).catch(() => undefined)
    const html = buildReportHtml(model, p?.full_name ?? 'Candidate', {
      head: HEAD,
      body: SCRIPT
    })
      .replace('<body>', '<body><div class="bar-top"><span>Choose <b>Save as PDF</b> in the print dialog to download this report.</span><button id="save" type="button">Save as PDF</button></div><div class="page">')
      .replace(`${SCRIPT}\n</body>`, `</div>${SCRIPT}\n</body>`)
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
  } catch (err) {
    return errorResponse(err)
  }
}
