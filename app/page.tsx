'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'

interface AttributionResult {
  campaign: string
  lastTouch: number
  wShaped: number
}

interface AttributionData {
  results: AttributionResult[]
  totalRevenue: number
  dealCount: number
  touchpointCount: number
}

type NodeStatus = 'pending' | 'running' | 'complete'

const PIPELINE_STEPS = [
  { key: 'ingest',         label: 'Fetching data' },
  { key: 'sequence',       label: 'Building customer journeys' },
  { key: 'attribution',    label: 'Running attribution models' },
  { key: 'format',         label: 'Formatting results' },
  { key: 'insights_start', label: 'Generating AI insights' },
]

export default function Dashboard() {
  const [data, setData] = useState<AttributionData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [nodeStatus, setNodeStatus] = useState<Record<string, NodeStatus>>({})

  useEffect(() => {
    fetch('/api/attribution')
      .then(res => res.json())
      .then(d => {
        setData(d)
        setLoading(false)
      })
      .catch(err => {
        setError(err.message)
        setLoading(false)
      })
  }, [])

  const generateReport = async () => {
    setReportLoading(true)
    setReport(null)
    setError(null)
    setNodeStatus({})

    const stepKeys = PIPELINE_STEPS.map(s => s.key)

    try {
      const res = await fetch('/api/report')
      if (!res.body) throw new Error('No response body')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() ?? ''

        for (const part of parts) {
          let eventType = ''
          let eventData = ''
          for (const line of part.split('\n')) {
            if (line.startsWith('event: ')) eventType = line.slice(7).trim()
            if (line.startsWith('data: '))  eventData = line.slice(6).trim()
          }
          if (!eventType || !eventData) continue

          const payload = JSON.parse(eventData)

          if (eventType === 'node') {
            const node = payload.node as string
            const idx = stepKeys.indexOf(node)
            const nextKey = stepKeys[idx + 1]

            setNodeStatus(prev => {
              const next: Record<string, NodeStatus> = { ...prev }
              if (node === 'insights_done') {
                next['insights_start'] = 'complete'
              } else {
                next[node] = 'complete'
                if (nextKey) next[nextKey] = 'running'
              }
              return next
            })
          } else if (eventType === 'report') {
            setReport(payload.report)
          } else if (eventType === 'error') {
            throw new Error(payload.error)
          }
        }
      }
    } catch (err: any) {
      setError(`Report failed: ${err.message}`)
    } finally {
      setReportLoading(false)
    }
  }

  if (loading) return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <p className="text-gray-400 text-lg">Running attribution models...</p>
    </div>
  )

  if (error && !data) return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <p className="text-red-400">Error: {error}</p>
    </div>
  )

  const formatCurrency = (value: number) =>
    `$${(value / 1000).toFixed(0)}K`

  const totalWshaped = data?.results.reduce((sum, r) => sum + r.wShaped, 0) || 0
  const showPipeline = reportLoading || Object.keys(nodeStatus).length > 0

  return (
    <div className="min-h-screen bg-gray-950 text-white p-8">

      {/* Header */}
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white mb-1">
            Attribution Pipeline
          </h1>
          <p className="text-gray-400">
            Campaign performance across attribution models
          </p>
        </div>
        <Link
          href="/upload"
          className="shrink-0 bg-purple-600 hover:bg-purple-700 text-white
                     text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          Upload Data
        </Link>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
          <p className="text-gray-400 text-sm mb-1">Closed Revenue</p>
          <p className="text-2xl font-bold text-white">
            ${(totalWshaped / 1000).toFixed(0)}K
          </p>
        </div>
        <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
          <p className="text-gray-400 text-sm mb-1">Closed Deals</p>
          <p className="text-2xl font-bold text-white">{data?.dealCount}</p>
        </div>
        <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
          <p className="text-gray-400 text-sm mb-1">Touchpoints Tracked</p>
          <p className="text-2xl font-bold text-white">{data?.touchpointCount}</p>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 mb-8">
        <h2 className="text-lg font-semibold mb-1">
          Last-Touch vs W-Shaped Attribution
        </h2>
        <p className="text-gray-400 text-sm mb-6">
          Revenue credited per campaign by model
        </p>
        <ResponsiveContainer width="100%" height={350}>
          <BarChart data={data?.results} margin={{ top: 5, right: 20, left: 20, bottom: 60 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
            <XAxis
              dataKey="campaign"
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              angle={-25}
              textAnchor="end"
              height={80}
            />
            <YAxis
              tickFormatter={formatCurrency}
              tick={{ fill: '#9ca3af', fontSize: 11 }}
            />
            <Tooltip
              formatter={(value: any) => [`$${Number(value).toLocaleString()}`, '']}
              contentStyle={{ backgroundColor: '#111827', border: '1px solid #374151' }}
              labelStyle={{ color: '#f9fafb' }}
            />
            <Legend wrapperStyle={{ paddingTop: '20px' }} />
            <Bar dataKey="lastTouch" name="Last Touch" fill="#3b82f6" radius={[4, 4, 0, 0]} />
            <Bar dataKey="wShaped"   name="W-Shaped"   fill="#8b5cf6" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Table */}
      <div className="bg-gray-900 rounded-xl border border-gray-800 mb-8">
        <div className="p-6 border-b border-gray-800">
          <h2 className="text-lg font-semibold">Campaign Breakdown</h2>
        </div>
        <table className="w-full">
          <thead>
            <tr className="text-gray-400 text-sm border-b border-gray-800">
              <th className="text-left p-4">Campaign</th>
              <th className="text-right p-4">Last Touch</th>
              <th className="text-right p-4">W-Shaped</th>
              <th className="text-right p-4">Difference</th>
            </tr>
          </thead>
          <tbody>
            {data?.results.map((row, i) => {
              const diff = row.wShaped - row.lastTouch
              return (
                <tr key={i} className="border-b border-gray-800 hover:bg-gray-800 transition-colors">
                  <td className="p-4 text-sm">{row.campaign}</td>
                  <td className="p-4 text-right text-sm text-blue-400">
                    ${row.lastTouch.toLocaleString()}
                  </td>
                  <td className="p-4 text-right text-sm text-purple-400">
                    ${row.wShaped.toLocaleString()}
                  </td>
                  <td className={`p-4 text-right text-sm font-medium ${diff > 0 ? 'text-green-400' : diff < 0 ? 'text-red-400' : 'text-gray-400'}`}>
                    {diff > 0 ? '+' : ''}{diff.toLocaleString()}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* AI Report */}
      <div className="bg-gray-900 rounded-xl border border-gray-800">
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">AI Attribution Report</h2>
            <p className="text-gray-400 text-sm mt-1">
              Plain English analysis for your VP of Revenue
            </p>
          </div>
          <button
            onClick={generateReport}
            disabled={reportLoading}
            className="bg-purple-600 hover:bg-purple-700 disabled:bg-purple-900
                       disabled:text-purple-400 text-white text-sm font-medium
                       px-4 py-2 rounded-lg transition-colors"
          >
            {reportLoading ? 'Generating...' : 'Generate Report'}
          </button>
        </div>
        <div className="p-6">

          {/* LangGraph pipeline visualization */}
          {showPipeline && (
            <div className="mb-6 p-4 bg-gray-800 rounded-lg border border-gray-700">
              <p className="text-xs text-gray-500 uppercase tracking-widest mb-3 font-medium">
                LangGraph Pipeline
              </p>
              <div className="space-y-2">
                {PIPELINE_STEPS.map((step, idx) => {
                  const status: NodeStatus = nodeStatus[step.key] ?? 'pending'
                  const isFirst = idx === 0
                  const autoRunning = reportLoading && status === 'pending' && isFirst

                  return (
                    <div key={step.key} className="flex items-center gap-3">
                      {status === 'complete' ? (
                        <span className="text-green-400 text-sm">✓</span>
                      ) : status === 'running' || autoRunning ? (
                        <div className="w-3 h-3 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <div className="w-3 h-3 rounded-full border border-gray-600" />
                      )}
                      <span className={`text-sm ${
                        status === 'complete'              ? 'text-gray-300' :
                        status === 'running' || autoRunning ? 'text-purple-300' :
                        'text-gray-600'
                      }`}>
                        {step.label}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <p className="text-red-400 text-sm mb-4">{error}</p>
          )}

          {/* Empty state */}
          {!report && !reportLoading && !showPipeline && (
            <p className="text-gray-500 text-sm">
              Click "Generate Report" to get an AI-written analysis of your attribution data.
            </p>
          )}

          {/* Report text */}
          {report && (
            <div className="max-w-none">
              {report.split('\n\n').map((paragraph, i) => (
                <p key={i} className="text-gray-300 text-sm leading-relaxed mb-4">
                  {paragraph.replace(/^##\s+/, '')}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  )
}
