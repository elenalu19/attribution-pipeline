import { NextResponse } from 'next/server'
import { ChatAnthropic } from '@langchain/anthropic'
import { HumanMessage } from '@langchain/core/messages'
import { attributionGraph } from '@/lib/attribution-graph'

const model = new ChatAnthropic({
  model: 'claude-sonnet-4-6',
  apiKey: process.env.ANTHROPIC_API_KEY,
})

export async function GET() {
  try {
    const state = await attributionGraph.invoke({} as any)

    const { results, channelCoverage, totalRevenue, dealCount, touchpointCount } = state

    const topCampaigns = results.slice(0, 5).map(r =>
      `  ${r.campaign}: last-touch $${r.lastTouch.toLocaleString()}, W-shaped $${r.wShaped.toLocaleString()}` +
      (r.wShapedRoas ? `, ROAS ${r.wShapedRoas}x` : '')
    ).join('\n')

    const channelLines = channelCoverage.map(c =>
      `  ${c.channel}: ${c.dealsInfluenced} deals influenced, ${c.winRate}% win rate` +
      (c.markov ? `, Markov credit $${c.markov.toLocaleString()}` : '')
    ).join('\n')

    const biggestGaps = results
      .map(r => ({ campaign: r.campaign, gap: r.wShaped - r.lastTouch }))
      .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
      .slice(0, 3)
      .map(r => `  ${r.campaign}: ${r.gap > 0 ? '+' : ''}$${r.gap.toLocaleString()} (W-shaped vs last-touch)`)
      .join('\n')

    const prompt = `You are a senior revenue operations analyst writing a monthly attribution report for a VP of Revenue at a B2B SaaS company.

Attribution data for this period:
- Total closed revenue: $${totalRevenue.toLocaleString()}
- Closed deals: ${dealCount}
- Touchpoints tracked: ${touchpointCount}

Top campaigns by W-shaped attribution:
${topCampaigns}

Channel performance (win rate + Markov removal-effect credit):
${channelLines}

Biggest gaps between last-touch and W-shaped (campaigns that look different depending on model):
${biggestGaps}

Write a concise 3-paragraph executive report that:
1. States what the data shows clearly and confidently — lead with the most important number
2. Explains the most important insight from the model comparison — which campaigns are being over- or under-credited by last-touch, and what that means for budget decisions
3. Makes one specific, actionable budget recommendation backed by the Markov or W-shaped data

Write in plain English. No bullet points. No jargon. Be direct and opinionated. Specific numbers only.`

    const response = await model.invoke([new HumanMessage(prompt)])
    const report = typeof response.content === 'string'
      ? response.content
      : response.content.map((b: any) => b.text ?? '').join('')

    return NextResponse.json({ report, generatedAt: new Date().toISOString() })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
