import { NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'
import { normalizeCompany, normalizeEmail } from '@/lib/normalize'
import { lastTouchCredit, wShapedCredit, buildPaths, markovChannelAttribution } from '@/lib/attribution'

const WON_STAGE = 'Closed Won'

export async function GET() {
  // Fetch all touchpoints
  const { data: touchpoints, error: tpError } = await supabase
    .from('touchpoints')
    .select('*')
    .order('touchpoint_date', { ascending: true })

  if (tpError) {
    return NextResponse.json({ error: tpError.message }, { status: 500 })
  }

  // Fetch EVERY deal (all stages), not just Closed Won. Won deals carry the
  // realized revenue we attribute; lost/open deals are kept so we can measure
  // per-channel win rate. Crediting only winners biases results toward
  // high-reach channels that appear in losing journeys too (survivorship bias).
  const { data: deals, error: dealError } = await supabase
    .from('deals')
    .select('*')

  if (dealError) {
    return NextResponse.json({ error: dealError.message }, { status: 500 })
  }

  // Group touchpoints by normalized contact email
  const touchpointsByContact: Record<string, any[]> = {}
  for (const tp of touchpoints) {
    const email = normalizeEmail(tp.contact_email)
    ;(touchpointsByContact[email] ||= []).push(tp)
  }

  // Map normalized company -> set of normalized contact emails seen for it
  const contactsByCompany: Record<string, Set<string>> = {}
  for (const tp of touchpoints) {
    const company = normalizeCompany(tp.company)
    if (!company) continue
    ;(contactsByCompany[company] ||= new Set()).add(normalizeEmail(tp.contact_email))
  }

  // Resolve a deal's full touchpoint journey via the normalized company join,
  // sorted chronologically.
  const journeyForDeal = (deal: any): any[] => {
    const company = normalizeCompany(deal.company_name)
    const emails = contactsByCompany[company] ?? new Set<string>()
    const journey: any[] = []
    for (const email of emails) {
      journey.push(...(touchpointsByContact[email] ?? []))
    }
    return journey.sort(
      (a, b) => new Date(a.touchpoint_date).getTime() - new Date(b.touchpoint_date).getTime()
    )
  }

  const lastTouchScores: Record<string, number> = {}
  const wShapedScores: Record<string, number> = {}
  const channelStats: Record<string, { influenced: number; won: number }> = {}
  const markovInputs: { channels: string[]; isWon: boolean }[] = []

  for (const deal of deals) {
    const journey = journeyForDeal(deal)
    if (journey.length === 0) continue

    const isWon = deal.deal_stage === WON_STAGE

    // Channel coverage (all deals — negative signal for Markov + win-rate)
    const channelsInJourney = new Set<string>(journey.map((tp) => tp.channel))
    for (const channel of channelsInJourney) {
      const stat = (channelStats[channel] ||= { influenced: 0, won: 0 })
      stat.influenced++
      if (isWon) stat.won++
    }

    // Markov path (all deals, channel sequence preserving repeats)
    markovInputs.push({ channels: journey.map(tp => tp.channel), isWon })

    if (!isWon) continue
    const dealValue = deal.amount

    lastTouchCredit(journey, dealValue, lastTouchScores)
    wShapedCredit(journey, dealValue, wShapedScores)
  }

  const wonDeals = deals.filter(d => d.deal_stage === WON_STAGE)
  const totalRevenue = wonDeals.reduce((sum, d) => sum + d.amount, 0)
  const markovAttrib = markovChannelAttribution(buildPaths(markovInputs), totalRevenue)

  // Fetch campaign spend for efficiency metrics
  const { data: spendRows } = await supabase.from('campaign_spend').select('*')
  const spendByKey: Record<string, number> = {}
  for (const row of spendRows ?? []) {
    const key = `${row.campaign_name} (${row.channel})`
    spendByKey[key] = (spendByKey[key] || 0) + row.spend
  }

  // Format for frontend
  const campaigns = [...new Set([
    ...Object.keys(lastTouchScores),
    ...Object.keys(wShapedScores)
  ])]

  const results = campaigns.map(campaign => {
    const lastTouch = Math.round(lastTouchScores[campaign] || 0)
    const wShaped = Math.round(wShapedScores[campaign] || 0)
    const spend = spendByKey[campaign] ?? null
    return {
      campaign,
      lastTouch,
      wShaped,
      spend,
      lastTouchRoas: spend ? Math.round((lastTouch / spend) * 10) / 10 : null,
      wShapedRoas:   spend ? Math.round((wShaped  / spend) * 10) / 10 : null,
    }
  }).sort((a, b) => b.wShaped - a.wShaped)

  // Spend by channel (summed across campaigns in that channel)
  const spendByChannel: Record<string, number> = {}
  for (const row of spendRows ?? []) {
    spendByChannel[row.channel] = (spendByChannel[row.channel] || 0) + row.spend
  }

  const channelCoverage = Object.entries(channelStats).map(([channel, stat]) => {
    const markov = markovAttrib[channel] ?? null
    const channelSpend = spendByChannel[channel] ?? null
    return {
      channel,
      dealsInfluenced: stat.influenced,
      dealsWon: stat.won,
      winRate: stat.influenced ? Math.round((stat.won / stat.influenced) * 100) : 0,
      markov,
      markovRoas: (markov !== null && channelSpend) ? Math.round((markov / channelSpend) * 10) / 10 : null,
    }
  }).sort((a, b) => b.dealsInfluenced - a.dealsInfluenced)

  const totalSpend = Object.values(spendByKey).reduce((s, v) => s + v, 0)

  return NextResponse.json({
    results,
    totalRevenue,
    totalSpend,
    dealCount: wonDeals.length,
    touchpointCount: touchpoints.length,
    totalDeals: deals.length,
    channelCoverage,
  })
}
