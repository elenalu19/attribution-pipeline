import { Annotation, StateGraph, START, END } from '@langchain/langgraph'
import { supabase } from './supabase'
import { normalizeCompany, normalizeEmail } from './normalize'
import {
  lastTouchCredit,
  wShapedCredit,
  buildPaths,
  markovChannelAttribution,
  CampaignResult,
  ChannelResult,
} from './attribution'

const WON_STAGE = 'Closed Won'

// ─── State ───────────────────────────────────────────────────────────────────

const S = Annotation.Root({
  // Raw data from Supabase
  touchpoints:          Annotation<any[]>,
  deals:                Annotation<any[]>,
  spendRows:            Annotation<any[]>,

  // Sequenced journeys (built in sequenceNode)
  touchpointsByContact: Annotation<Record<string, any[]>>,
  contactsByCompany:    Annotation<Record<string, string[]>>,

  // Attribution scores (built in attributionNode)
  lastTouchScores:      Annotation<Record<string, number>>,
  wShapedScores:        Annotation<Record<string, number>>,
  markovAttrib:         Annotation<Record<string, number>>,
  channelStats:         Annotation<Record<string, { influenced: number; won: number }>>,
  markovInputs:         Annotation<{ channels: string[]; isWon: boolean }[]>,

  // Formatted output (built in formatNode)
  results:              Annotation<CampaignResult[]>,
  channelCoverage:      Annotation<ChannelResult[]>,
  totalRevenue:         Annotation<number>,
  totalSpend:           Annotation<number>,
  dealCount:            Annotation<number>,
  touchpointCount:      Annotation<number>,
  totalDeals:           Annotation<number>,
})

type State = typeof S.State

// ─── Nodes ───────────────────────────────────────────────────────────────────

async function ingestNode(_state: State): Promise<Partial<State>> {
  const [
    { data: touchpoints, error: tpErr },
    { data: deals, error: dealErr },
    { data: spendRows },
  ] = await Promise.all([
    supabase.from('touchpoints').select('*').order('touchpoint_date', { ascending: true }),
    supabase.from('deals').select('*'),
    supabase.from('campaign_spend').select('*'),
  ])

  if (tpErr)   throw new Error(`touchpoints: ${tpErr.message}`)
  if (dealErr) throw new Error(`deals: ${dealErr.message}`)

  return {
    touchpoints: touchpoints ?? [],
    deals:       deals       ?? [],
    spendRows:   spendRows   ?? [],
  }
}

async function sequenceNode(state: State): Promise<Partial<State>> {
  const touchpointsByContact: Record<string, any[]> = {}
  const contactsByCompanySet: Record<string, Set<string>> = {}

  for (const tp of state.touchpoints) {
    const email = normalizeEmail(tp.contact_email)
    ;(touchpointsByContact[email] ||= []).push(tp)
  }

  for (const tp of state.touchpoints) {
    const company = normalizeCompany(tp.company)
    if (!company) continue
    ;(contactsByCompanySet[company] ||= new Set()).add(normalizeEmail(tp.contact_email))
  }

  const contactsByCompany: Record<string, string[]> = {}
  for (const [company, emails] of Object.entries(contactsByCompanySet)) {
    contactsByCompany[company] = [...emails]
  }

  return { touchpointsByContact, contactsByCompany }
}

async function attributionNode(state: State): Promise<Partial<State>> {
  const { touchpoints, deals, touchpointsByContact, contactsByCompany } = state

  const lastTouchScores: Record<string, number> = {}
  const wShapedScores:   Record<string, number> = {}
  const channelStats:    Record<string, { influenced: number; won: number }> = {}
  const markovInputs:    { channels: string[]; isWon: boolean }[] = []

  const journeyForDeal = (deal: any): any[] => {
    const company = normalizeCompany(deal.company_name)
    const emails  = contactsByCompany[company] ?? []
    const journey: any[] = []
    for (const email of emails) journey.push(...(touchpointsByContact[email] ?? []))
    return journey.sort(
      (a, b) => new Date(a.touchpoint_date).getTime() - new Date(b.touchpoint_date).getTime()
    )
  }

  for (const deal of deals) {
    const journey = journeyForDeal(deal)
    if (journey.length === 0) continue

    const isWon = deal.deal_stage === WON_STAGE
    const channelsInJourney = new Set<string>(journey.map((tp: any) => tp.channel))

    for (const channel of channelsInJourney) {
      const stat = (channelStats[channel] ||= { influenced: 0, won: 0 })
      stat.influenced++
      if (isWon) stat.won++
    }

    markovInputs.push({ channels: journey.map((tp: any) => tp.channel), isWon })

    if (!isWon) continue
    lastTouchCredit(journey, deal.amount, lastTouchScores)
    wShapedCredit(journey, deal.amount, wShapedScores)
  }

  const wonDeals     = deals.filter((d: any) => d.deal_stage === WON_STAGE)
  const totalRevenue = wonDeals.reduce((sum: number, d: any) => sum + d.amount, 0)
  const markovAttrib = markovChannelAttribution(buildPaths(markovInputs), totalRevenue)

  return {
    lastTouchScores,
    wShapedScores,
    channelStats,
    markovInputs,
    markovAttrib,
    totalRevenue,
    dealCount:       wonDeals.length,
    touchpointCount: touchpoints.length,
    totalDeals:      deals.length,
  }
}

async function formatNode(state: State): Promise<Partial<State>> {
  const { lastTouchScores, wShapedScores, markovAttrib, channelStats, spendRows } = state

  const spendByKey:     Record<string, number> = {}
  const spendByChannel: Record<string, number> = {}
  for (const row of spendRows) {
    const key = `${row.campaign_name} (${row.channel})`
    spendByKey[key]          = (spendByKey[key]          || 0) + row.spend
    spendByChannel[row.channel] = (spendByChannel[row.channel] || 0) + row.spend
  }

  const campaigns = [...new Set([...Object.keys(lastTouchScores), ...Object.keys(wShapedScores)])]

  const results: CampaignResult[] = campaigns.map(campaign => {
    const lastTouch = Math.round(lastTouchScores[campaign] || 0)
    const wShaped   = Math.round(wShapedScores[campaign]   || 0)
    const spend     = spendByKey[campaign] ?? null
    return {
      campaign,
      lastTouch,
      wShaped,
      spend,
      lastTouchRoas: spend ? Math.round((lastTouch / spend) * 10) / 10 : null,
      wShapedRoas:   spend ? Math.round((wShaped   / spend) * 10) / 10 : null,
    }
  }).sort((a, b) => b.wShaped - a.wShaped)

  const channelCoverage: ChannelResult[] = Object.entries(channelStats).map(([channel, stat]) => {
    const markov      = markovAttrib[channel]      ?? null
    const channelSpend = spendByChannel[channel]   ?? null
    return {
      channel,
      dealsInfluenced: stat.influenced,
      dealsWon:        stat.won,
      winRate:         stat.influenced ? Math.round((stat.won / stat.influenced) * 100) : 0,
      markov,
      markovRoas: (markov !== null && channelSpend)
        ? Math.round((markov / channelSpend) * 10) / 10
        : null,
    }
  }).sort((a, b) => b.dealsInfluenced - a.dealsInfluenced)

  const totalSpend = Object.values(spendByKey).reduce((s, v) => s + v, 0)

  return { results, channelCoverage, totalSpend }
}

// ─── Graph ───────────────────────────────────────────────────────────────────

export const attributionGraph = new StateGraph(S)
  .addNode('ingest',      ingestNode)
  .addNode('sequence',    sequenceNode)
  .addNode('attribution', attributionNode)
  .addNode('format',      formatNode)
  .addEdge(START,         'ingest')
  .addEdge('ingest',      'sequence')
  .addEdge('sequence',    'attribution')
  .addEdge('attribution', 'format')
  .addEdge('format',      END)
  .compile()

export type { State as AttributionGraphState }
