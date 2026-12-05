import type { Metadata } from 'next'
import { Icon, type IconName } from '@/components/Icon'
import { candidateState, type CandidateOverview } from '@/lib/candidates'
import { hours } from '@/lib/format'
import { requireAdminPage } from '@/lib/auth/admin'
import { can } from '@/lib/permissions'
import { userClient } from '@/lib/supabase/server'
import { CandidatesView } from './CandidatesView'

export const metadata: Metadata = { title: 'Candidates' }

function Stat({ label, value, sub, icon, tone }: { label: string; value: string; sub: string; icon: IconName; tone: string }) {
  return (
    <div className="card stat">
      <div>
        <span className="label">{label}</span>
        <strong className="num">{value}</strong>
        <span className="sub">{sub}</span>
      </div>
      <span className={`stat-icon tone-${tone}`}><Icon name={icon} size={20} /></span>
    </div>
  )
}

export default async function CandidatesPage() {
  const admin = await requireAdminPage()
  const supabase = await userClient()
  const { data, error } = await supabase
    .from('candidate_overview')
    .select('*')
    .order('created_at', { ascending: false })
    .returns<CandidateOverview[]>()
  if (error) throw new Error('Could not load candidates')
  const rows = data ?? []
  const live = rows.filter((r) => r.is_live)
  const used = rows.reduce((s, r) => s + r.minutes_used, 0)
  const left = rows.reduce((s, r) => s + (r.status === 'revoked' ? 0 : r.minutes_left), 0)
  const withAccess = rows.filter((r) => candidateState(r) !== 'Revoked').length

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Candidates</h1>
          <p>Add a candidate, share their access code, top up hours and review their sessions. 1 credit = 1 hour.</p>
        </div>
      </div>
      <div className="stats">
        <Stat label="Candidates" value={String(rows.length)} sub={`${withAccess} with access`} icon="users" tone="green" />
        <Stat label="Live now" value={String(live.length)} sub={live.map((r) => r.full_name).slice(0, 2).join(', ') || 'Nobody'} icon="pulse" tone="red" />
        <Stat label="Hours used" value={hours(used)} sub="Across all candidates" icon="chart" tone="orange" />
        <Stat label="Hours left" value={hours(left)} sub="Unused balance" icon="clock" tone="blue" />
      </div>
      <CandidatesView rows={rows} canAdd={can(admin, 'add_candidates')} />
    </main>
  )
}
