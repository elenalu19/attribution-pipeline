import { ChatAnthropic } from '@langchain/anthropic'
import { HumanMessage } from '@langchain/core/messages'
import { attributionGraph } from '@/lib/attribution-graph'

const model = new ChatAnthropic({
  model: 'claude-sonnet-4-6',
  apiKey: process.env.ANTHROPIC_API_KEY,
})

export async function GET() {
  const encoder = new TextEncoder()

  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: object) =>
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        )

      try {
        const accState: any = {}

        for await (const chunk of await attributionGraph.stream({} as any, {
          streamMode: 'updates',
        })) {
          const nodeName = Object.keys(chunk)[0] as string
          Object.assign(accState, (chunk as any)[nodeName])
          send('node', { node: nodeName })
        }

        // Claude insights step
        send('node', { node: 'insights_start' })

        const { results = [], channelCoverage = [], totalRevenue = 0, dealCount = 0, touchpointCount = 0 } = accState

        const topCampaigns = results.slice(0, 5).map((r: any) =>
          `  ${r.campaign}: last-touch $${r.lastTouch.toLocaleString()}, W-shaped $${r.wShaped.toLocaleString()}` +
          (r.wShapedRoas ? `, ROAS ${r.wShapedRoas}x` : '')
        ).join('\n')

        const channelLines = channelCoverage.map((c: any) =>
          `  ${c.channel}: ${c.dealsInfluenced} deals influenced, ${c.winRate}% win rate` +
          (c.markov ? `, Markov credit $${c.markov.toLocaleString()}` : '')
        ).join('\n')

        const biggestGaps = results
          .map((r: any) => ({ campaign: r.campaign, gap: r.wShaped - r.lastTouch }))
          .sort((a: any, b: any) => Math.abs(b.gap) - Math.abs(a.gap))
          .slice(0, 3)
          .map((r: any) => `  ${r.campaign}: ${r.gap > 0 ? '+' : ''}$${r.gap.toLocaleString()} (W-shaped vs last-touch)`)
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
        const report =
          typeof response.content === 'string'
            ? response.content
            : (response.content as any[]).map((b) => b.text ?? '').join('')

        send('node', { node: 'insights_done' })
        send('report', { report, generatedAt: new Date().toISOString() })
      } catch (err: any) {
        send('error', { error: err.message })
      }

      controller.close()
    },
  })

  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}
