/**
 * Pure attribution math — no I/O, no Supabase.
 * Each function is a self-contained unit so LangGraph nodes can wrap them directly.
 */

// ─── Shared types ────────────────────────────────────────────────────────────

export interface CampaignResult {
  campaign: string
  lastTouch: number
  wShaped: number
  spend: number | null
  lastTouchRoas: number | null
  wShapedRoas: number | null
}

export interface ChannelResult {
  channel: string
  dealsInfluenced: number
  dealsWon: number
  winRate: number
  markov: number | null        // revenue attributed by removal-effect model
  markovRoas: number | null
}

// ─── Last-touch ──────────────────────────────────────────────────────────────

export function lastTouchCredit(
  journey: { campaign_name: string; channel: string }[],
  dealValue: number,
  scores: Record<string, number>
): void {
  const last = journey[journey.length - 1]
  const key = `${last.campaign_name} (${last.channel})`
  scores[key] = (scores[key] || 0) + dealValue
}

// ─── W-shaped ────────────────────────────────────────────────────────────────

export function wShapedCredit(
  journey: { campaign_name: string; channel: string; interaction_type: string }[],
  dealValue: number,
  scores: Record<string, number>
): void {
  const first = journey[0]
  const lead = journey.find(tp =>
    tp.interaction_type === 'Form Fill' || tp.interaction_type === 'Webinar Registration'
  ) ?? journey[Math.floor(journey.length * 0.3)]
  const opp = journey.find(tp =>
    tp.interaction_type === 'Demo Request'
  ) ?? journey[Math.floor(journey.length * 0.7)]

  const add = (tp: typeof first, credit: number) => {
    const key = `${tp.campaign_name} (${tp.channel})`
    scores[key] = (scores[key] || 0) + credit
  }

  add(first, dealValue * 0.30)
  add(lead,  dealValue * 0.30)
  add(opp,   dealValue * 0.30)

  const remaining = journey.filter(tp => tp !== first && tp !== lead && tp !== opp)
  const slice = (dealValue * 0.10) / (remaining.length || 1)
  for (const tp of remaining) add(tp, slice)
}

// ─── Markov removal-effect ───────────────────────────────────────────────────

type TransitionMap = Map<string, Map<string, number>>

/**
 * Build one path per deal: ['Start', channel, channel, ..., 'Converted'|'Non-Converted'].
 * Operates at channel level — Markov weights are data-derived, not hand-set.
 */
export function buildPaths(
  deals: { channels: string[]; isWon: boolean }[]
): string[][] {
  return deals
    .filter(d => d.channels.length > 0)
    .map(d => ['Start', ...d.channels, d.isWon ? 'Converted' : 'Non-Converted'])
}

function countTransitions(paths: string[][]): TransitionMap {
  const counts: TransitionMap = new Map()
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i++) {
      const from = path[i], to = path[i + 1]
      const row = counts.get(from) ?? new Map<string, number>()
      row.set(to, (row.get(to) ?? 0) + 1)
      counts.set(from, row)
    }
  }
  return counts
}

function toProbabilities(counts: TransitionMap): TransitionMap {
  const matrix: TransitionMap = new Map()
  for (const [from, tos] of counts) {
    const total = [...tos.values()].reduce((s, v) => s + v, 0)
    const row = new Map<string, number>()
    for (const [to, n] of tos) row.set(to, n / total)
    matrix.set(from, row)
  }
  return matrix
}

/** Value iteration to find P(Converted | Start) for an absorbing Markov chain. */
function conversionRate(matrix: TransitionMap, channels: string[]): number {
  const p = new Map<string, number>([['Converted', 1], ['Non-Converted', 0]])
  for (let iter = 0; iter < 2000; iter++) {
    let maxDelta = 0
    for (const state of ['Start', ...channels]) {
      const transitions = matrix.get(state)
      if (!transitions) continue
      let next = 0
      for (const [s, prob] of transitions) next += prob * (p.get(s) ?? 0)
      maxDelta = Math.max(maxDelta, Math.abs(next - (p.get(state) ?? 0)))
      p.set(state, next)
    }
    if (maxDelta < 1e-12) break
  }
  return p.get('Start') ?? 0
}

/**
 * Markov removal-effect attribution.
 * Returns revenue credited to each channel, proportional to how much conversion
 * probability drops when that channel is removed from all paths.
 */
export function markovChannelAttribution(
  paths: string[][],
  totalRevenue: number
): Record<string, number> {
  const allStates = new Set(paths.flat())
  const channels = [...allStates].filter(
    s => s !== 'Start' && s !== 'Converted' && s !== 'Non-Converted'
  )

  const counts = countTransitions(paths)
  const baseline = conversionRate(toProbabilities(counts), channels)

  const removalEffects: Record<string, number> = {}
  for (const removed of channels) {
    // Redirect any transition that would enter `removed` → Non-Converted instead
    const reduced: TransitionMap = new Map()
    for (const [from, tos] of counts) {
      if (from === removed) continue
      const row = new Map<string, number>()
      for (const [to, n] of tos) {
        const dest = to === removed ? 'Non-Converted' : to
        row.set(dest, (row.get(dest) ?? 0) + n)
      }
      reduced.set(from, row)
    }
    const remainingChannels = channels.filter(c => c !== removed)
    const reduced_rate = conversionRate(toProbabilities(reduced), remainingChannels)
    removalEffects[removed] = Math.max(0, baseline - reduced_rate)
  }

  const totalEffect = Object.values(removalEffects).reduce((s, v) => s + v, 0)
  if (totalEffect === 0) return Object.fromEntries(channels.map(c => [c, 0]))

  return Object.fromEntries(
    channels.map(c => [c, Math.round((removalEffects[c] / totalEffect) * totalRevenue)])
  )
}
