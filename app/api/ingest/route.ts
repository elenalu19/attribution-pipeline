import { NextResponse } from 'next/server'
import { extractRows, ingestTouchpoints, isAuthorized } from '@/lib/ingest'

/**
 * Authenticated ingestion webhook for external automation
 * (Zapier / Make / Clay). Point those tools at:
 *   POST https://<your-app>/api/ingest
 * with header `x-webhook-secret: <INGEST_SECRET>` and a JSON body that is
 * either a single touchpoint object, a bare array, or { touchpoints: [...] }.
 *
 * Upserts on touchpoint_id, so retries and duplicate deliveries are idempotent.
 */
export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const rows = await extractRows(request)
  const result = await ingestTouchpoints(rows)

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  return NextResponse.json({ upserted: result.count })
}
