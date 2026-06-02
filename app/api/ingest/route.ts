import { NextResponse } from 'next/server'
import { extractRows, ingestTouchpoints, isAuthorized } from '@/lib/ingest'

const PENDO_TRACK_URL = 'https://data.pendo.io/data/track'
const PENDO_INTEGRATION_KEY = '4ae1887d-64c7-443a-9e2f-b871d1b012fc'

async function pendoTrackServer(event: string, properties: Record<string, unknown>) {
  try {
    await fetch(PENDO_TRACK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-pendo-integration-key': PENDO_INTEGRATION_KEY,
      },
      body: JSON.stringify({
        type: 'track',
        event,
        visitorId: 'system',
        accountId: 'system',
        timestamp: Date.now(),
        properties,
      }),
    })
  } catch {
    // Do not let tracking failures break the webhook
  }
}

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
  const contentType = request.headers.get('content-type') || ''

  if (!isAuthorized(request)) {
    // Pendo Track: webhook_ingestion_failed (auth failure)
    await pendoTrackServer('webhook_ingestion_failed', {
      errorMessage: 'Unauthorized',
      statusCode: 401,
      contentType,
      isAuthFailure: true,
    })
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const rows = await extractRows(request)
  const result = await ingestTouchpoints(rows)

  if (!result.ok) {
    // Pendo Track: webhook_ingestion_failed (data/db error)
    await pendoTrackServer('webhook_ingestion_failed', {
      errorMessage: (result.error || 'Unknown error').substring(0, 100),
      statusCode: result.status,
      contentType,
      isAuthFailure: false,
    })
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  // Pendo Track: webhook_ingestion_completed
  await pendoTrackServer('webhook_ingestion_completed', {
    upsertedCount: result.count,
    contentType,
    source: 'webhook',
  })

  return NextResponse.json({ upserted: result.count })
}
