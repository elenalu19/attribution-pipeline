'use client'

declare global {
  interface Window {
    pendo?: { track: (event: string, properties?: Record<string, unknown>) => void }
  }
}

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

export default function Dashboard() {
  const [data, setData] = useState<AttributionData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [reportLoading, setReportLoading] = useState(false)

  useEffect(() => {
    fetch('/api/attribution')
      .then(res => res.json())
      .then(d => {
        setData(d)
        setLoading(false)

        // Pendo Track: attribution_analysis_completed
        if (typeof window !== 'undefined' && window.pendo) {
          const channelSet = new Set(d.results?.map((r: AttributionResult) => r.campaign) || [])
          window.pendo.track('attribution_analysis_completed', {
            totalRevenue: d.totalRevenue,
            dealCount: d.dealCount,
            touchpointCount: d.touchpointCount,
            campaignCount: d.results?.length || 0,
            channelCount: channelSet.size,
          })
        }
      })
      .catch(err => {
        setError(err.message)
        setLoading(false)
      })
  }, [])

  const generateReport = async () => {
    setReportLoading(true)
    try {
      const res = await fetch('/api/report')
      const reportData = await res.json()
      setReport(reportData.report)

      // Pendo Track: ai_report_generated
      if (typeof window !== 'undefined' && window.pendo && reportData.report) {
        window.pendo.track('ai_report_generated', {
          reportLength: reportData.report.length,
          generatedAt: new Date().toISOString(),
          totalRevenue: data?.totalRevenue || 0,
          dealCount: data?.dealCount || 0,
          touchpointCount: data?.touchpointCount || 0,
          campaignCount: data?.results?.length || 0,
        })
      }
    } catch {
      // Don't let report generation errors crash the UI
    } finally {
      setReportLoading(false)
    }
  }

  if (loading) return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <p className="text-gray-400 text-lg">Running attribution models...</p>
    </div>
  )

  if (error) return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <p className="text-red-400">Error: {error}</p>
    </div>
  )

  const formatCurrency = (value: number) =>
    `$${(value / 1000).toFixed(0)}K`

  const totalWshaped = data?.results.reduce((sum, r) => sum + r.wShaped, 0) || 0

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
            <Legend
              wrapperStyle={{ paddingTop: '20px' }}
            />
            <Bar dataKey="lastTouch" name="Last Touch" fill="#3b82f6" radius={[4, 4, 0, 0]} />
            <Bar dataKey="wShaped" name="W-Shaped" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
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
          {!report && !reportLoading && (
            <p className="text-gray-500 text-sm">
              Click "Generate Report" to get an AI-written analysis of your attribution data.
            </p>
          )}
          {reportLoading && (
            <div className="flex items-center gap-3">
              <div className="w-4 h-4 border-2 border-purple-500 border-t-transparent
                              rounded-full animate-spin" />
              <p className="text-gray-400 text-sm">Analyzing attribution data...</p>
            </div>
          )}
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
