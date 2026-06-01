import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { supabase } from '@/lib/supabase'

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
})

export async function GET() {
  // Fetch attribution data
  const { data: touchpoints } = await supabase
    .from('touchpoints')
    .select('*')
    .order('touchpoint_date', { ascending: true })

  const { data: deals } = await supabase
    .from('deals')
    .select('*')
    .eq('deal_stage', 'Closed Won')

  if (!touchpoints || !deals) {
    return NextResponse.json({ error: 'Failed to fetch data' }, { status: 500 })
  }

  // Build attribution summary for Claude
  const totalRevenue = deals.reduce((sum, d) => sum + d.amount, 0)
  const channelSummary: Record<string, { firstTouches: number, totalTouches: number, dealValue: number, contacts: Set<string> }> = {}

  // Group touchpoints by contact
  const touchpointsByContact: Record<string, any[]> = {}
  for (const tp of touchpoints) {
    if (!touchpointsByContact[tp.contact_email]) {
      touchpointsByContact[tp.contact_email] = []
    }
    touchpointsByContact[tp.contact_email].push(tp)
  }

  // Analyze channel performance
  for (const tp of touchpoints) {
    const channel = tp.channel
    if (!channelSummary[channel]) {
      channelSummary[channel] = { firstTouches: 0, totalTouches: 0, dealValue: 0, contacts: new Set() }
    }
    channelSummary[channel].totalTouches++
    channelSummary[channel].contacts.add(tp.contact_email)
    channelSummary[channel].dealValue += tp.deal_value / 
      (touchpointsByContact[tp.contact_email]?.length || 1)

    // Check if first touch for this contact
    const contactTps = touchpointsByContact[tp.contact_email]
    const sorted = [...contactTps].sort((a, b) => 
      new Date(a.touchpoint_date).getTime() - new Date(b.touchpoint_date).getTime()
    )
    if (sorted[0].touchpoint_id === tp.touchpoint_id) {
      channelSummary[channel].firstTouches++
    }
  }

  // Format for Claude prompt
  const channelData = Object.entries(channelSummary).map(([channel, stats]) => ({
    channel,
    firstTouches: stats.firstTouches,
    totalTouches: stats.totalTouches,
    uniqueContacts: stats.contacts.size,
  })).sort((a, b) => b.firstTouches - a.firstTouches)

  const prompt = `You are a senior revenue operations analyst writing a monthly attribution report for a VP of Revenue at a B2B SaaS company selling into healthcare.

Here is the campaign performance data for this period:

Total closed revenue: $${totalRevenue.toLocaleString()}
Closed deals: ${deals.length}
Total touchpoints tracked: ${touchpoints.length}

Channel performance breakdown:
${channelData.map(c => 
  `- ${c.channel}: ${c.firstTouches} first touches, ${c.totalTouches} total touchpoints, ${c.uniqueContacts} unique contacts reached`
).join('\n')}

Key context: 
- Last-touch attribution gives Email Sequence 100% of revenue credit
- W-shaped attribution reveals LinkedIn Ad started ${channelData.find(c => c.channel === 'LinkedIn Ad')?.firstTouches || 0} out of ${deals.length} closed deals as the first touch

Write a concise 3-paragraph executive report that:
1. States what the data shows clearly and confidently
2. Explains the most important insight — the gap between what last-touch credits vs what W-shaped reveals
3. Makes one specific, actionable budget recommendation

Write in plain English. No bullet points. No jargon. Write as if you are advising the VP directly. Be specific with numbers. Be opinionated.`

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1000,
    messages: [{ role: 'user', content: prompt }]
  })

  const report = message.content[0].type === 'text' ? message.content[0].text : ''

  return NextResponse.json({ report, generatedAt: new Date().toISOString() })
}