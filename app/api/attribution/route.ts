import { NextResponse } from 'next/server'
import { attributionGraph } from '@/lib/attribution-graph'

export async function GET() {
  try {
    const state = await attributionGraph.invoke({} as any)
    return NextResponse.json({
      results:         state.results,
      channelCoverage: state.channelCoverage,
      totalRevenue:    state.totalRevenue,
      totalSpend:      state.totalSpend,
      dealCount:       state.dealCount,
      touchpointCount: state.touchpointCount,
      totalDeals:      state.totalDeals,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
