import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { api } from '../utils/api'
import Sidebar from '../components/Sidebar'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const INSIGHT_ICONS = { weekend_drop: '📉', missed_habit: '⚠️', strong_habit: '🔥', default: '💡' }
const POLL_INTERVAL = 15000

export default function AnalyticsPage() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [history, setHistory] = useState([])
  const [streaks, setStreaks] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [pulse, setPulse] = useState(false)
  const pollRef = useRef(null)

  const loadAll = useCallback(async (silent = false) => {
    if (!user) return
    if (!silent) setRefreshing(true)
    setPulse(true)
    setTimeout(() => setPulse(false), 800)
    try {
      const userId = user.id  // UUID string from /auth/me
      const [analyticsData, historyData, streakData] = await Promise.all([
        api.getAnalytics(userId),
        api.getHistory(14),
        api.getStreaks(),
      ])
      setData(analyticsData)
      setLastUpdated(new Date())
      const byDate = {}
      for (const log of historyData.logs || []) {
        const d = (log.logged_date || '').split('T')[0]
        byDate[d] = (byDate[d] || 0) + 1
      }
      const days = []
      for (let i = 13; i >= 0; i--) {
        const date = new Date()
        date.setDate(date.getDate() - i)
        const key = date.toISOString().split('T')[0]
        days.push({ date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), habits: byDate[key] || 0 })
      }
      setHistory(days)
      setStreaks((streakData.streaks || []).sort((a, b) => b.streak - a.streak).slice(0, 6))
    } catch (e) {
      console.error('[AnalyticsPage] error:', e.message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [user])

  useEffect(() => { if (user) loadAll(false) }, [user, loadAll])

  useEffect(() => {
    if (!user) return
    pollRef.current = setInterval(() => loadAll(true), POLL_INTERVAL)
    return () => clearInterval(pollRef.current)
  }, [user, loadAll])

  const handleRefresh = async () => {
    setRefreshing(true)
    await api.refreshAnalytics().catch(() => {})
    await loadAll(false)
  }

  const weekChart = DAY_LABELS.map((day, i) => {
    const found = (data?.weeklyActivity || []).find(w => parseInt(w.dow) === i)
    return { day, habits: found ? parseInt(found.count) : 0 }
  })

  const categoryData = (data?.completionByCategory || []).map(c => ({
    category: c.category,
    total: parseInt(c.total_habits),
    done: parseInt(c.completed_today),
    pct: parseInt(c.total_habits) > 0 ? Math.round((parseInt(c.completed_today) / parseInt(c.total_habits)) * 100) : 0,
  }))

  if (loading) return (
    <div className="flex min-h-screen bg-[#f5f5f5]">
      <Sidebar />
      <main className="flex-1 flex items-center justify-center">
        <div className="text-center"><div className="text-3xl text-gray-300 mb-2">⟳</div><p className="text-sm text-gray-400">Loading analytics…</p></div>
      </main>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-[#f5f5f5]">
      <Sidebar />
      <main className="flex-1 p-6 overflow-y-auto">

        <div className="flex items-center justify-between mb-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold">Analytics</h1>
              <span className={`flex items-center gap-1.5 text-xs font-medium transition-all duration-300 ${pulse ? 'text-green-600' : 'text-gray-400'}`}>
                <span className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${pulse ? 'bg-green-500' : 'bg-gray-300'}`}></span>
                {pulse ? 'Updating…' : 'Live · 15s'}
              </span>
            </div>
            <p className="text-sm text-gray-400 mt-0.5">
              Patterns and insights from your habits
              {lastUpdated && <span className="ml-2 text-xs text-gray-300">· {lastUpdated.toLocaleTimeString()}</span>}
            </p>
          </div>
          <button onClick={handleRefresh} disabled={refreshing}
            className="flex items-center gap-2 px-4 py-2 bg-white rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 transition card disabled:opacity-50">
            <span className={refreshing ? 'animate-spin inline-block' : ''}>↻</span>
            {refreshing ? 'Refreshing…' : 'Refresh Now'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="card p-5">
            <p className="text-xs text-gray-400 mb-2">Health Score</p>
            <div className="relative w-24 h-24 mx-auto">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="#f0f0f0" strokeWidth="3" />
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="#111" strokeWidth="3"
                  strokeDasharray={`${data?.healthScore || 0} 100`} strokeLinecap="round" className="transition-all duration-700" />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-2xl font-bold">{data?.healthScore || 0}</span>
              </div>
            </div>
            <p className="text-center text-xs text-gray-400 mt-1">out of 100</p>
          </div>
          <div className="card p-5 flex flex-col justify-between">
            <p className="text-xs text-gray-400">Completed Today</p>
            <div><span className="text-4xl font-bold">{data?.completedToday || 0}</span><span className="text-gray-400 text-sm ml-1">/ {data?.totalHabits || 0}</span></div>
            <p className="text-xs text-gray-400">habits logged</p>
          </div>
          <div className="card p-5 flex flex-col justify-between">
            <p className="text-xs text-gray-400">Top Streak</p>
            <div><span className="text-4xl font-bold">{streaks[0]?.streak || 0}</span><span className="text-xs text-gray-400 ml-1">days</span></div>
            <p className="text-xs text-gray-400 truncate">{streaks[0]?.name || '—'}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-4">
          <div className="card p-5">
            <p className="text-sm font-semibold mb-4">14-Day Activity</p>
            {history.some(d => d.habits > 0) ? (
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={history} barSize={14}>
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#aaa' }} interval={2} tickLine={false} axisLine={false} />
                  <YAxis hide allowDecimals={false} />
                  <Tooltip contentStyle={{ background: '#fff', border: '1px solid #f0f0f0', borderRadius: 8, fontSize: 12 }} cursor={{ fill: '#f5f5f5' }} />
                  <Bar dataKey="habits" fill="#111" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-40 flex items-center justify-center text-sm text-gray-400">Start logging habits to see activity!</div>
            )}
          </div>
          <div className="card p-5">
            <p className="text-sm font-semibold mb-4">Habits by Day of Week</p>
            {weekChart.some(d => d.habits > 0) ? (
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={weekChart} barSize={20}>
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#aaa' }} tickLine={false} axisLine={false} />
                  <YAxis hide allowDecimals={false} />
                  <Tooltip contentStyle={{ background: '#fff', border: '1px solid #f0f0f0', borderRadius: 8, fontSize: 12 }} cursor={{ fill: '#f5f5f5' }} />
                  <Bar dataKey="habits" fill="#111" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-40 flex items-center justify-center text-sm text-gray-400">No data yet for this week.</div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-4">
          <div className="card p-5">
            <p className="text-sm font-semibold mb-4">Today by Category</p>
            {categoryData.length === 0 ? (
              <p className="text-xs text-gray-400 py-4 text-center">No habits found. Add some from the Dashboard!</p>
            ) : (
              <div className="space-y-3">
                {categoryData.map(c => (
                  <div key={c.category}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="capitalize text-gray-600">{c.category}</span>
                      <span className="text-gray-400">{c.done}/{c.total} · {c.pct}%</span>
                    </div>
                    <div className="bg-gray-100 rounded-full h-1.5 overflow-hidden">
                      <div className="h-full bg-black rounded-full transition-all duration-500" style={{ width: `${c.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card p-5">
            <p className="text-sm font-semibold mb-4">🔥 Top Streaks</p>
            {streaks.length === 0 ? (
              <p className="text-xs text-gray-400 py-4 text-center">Log habits consistently to build streaks!</p>
            ) : (
              <div className="space-y-2">
                {streaks.map((s, i) => (
                  <div key={s.id} className="flex items-center gap-3 py-1">
                    <span className="text-sm w-5 text-gray-300 font-medium">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{s.name}</p>
                      <p className="text-xs text-gray-400 capitalize">{s.category}</p>
                    </div>
                    <span className="text-sm font-bold">{s.streak}d</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm font-semibold">💡 Pattern Insights</p>
            <span className="text-xs text-gray-400">Auto-generated · updates as you log</span>
          </div>
          {(data?.insights || []).length === 0 ? (
            <div className="text-center py-6">
              <p className="text-2xl mb-2">🌱</p>
              <p className="text-sm text-gray-400">Keep logging habits — insights will appear as patterns emerge.</p>
              <button onClick={handleRefresh} disabled={refreshing}
                className="mt-3 px-4 py-2 bg-black text-white rounded-xl text-xs font-medium hover:bg-gray-800 transition disabled:opacity-50">
                {refreshing ? 'Analysing…' : 'Analyse Now'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {(data?.insights || []).map(insight => (
                <div key={insight.id} className="bg-gray-50 rounded-xl p-4 fade-in">
                  <div className="flex items-start gap-2">
                    <span className="text-xl">{INSIGHT_ICONS[insight.insight_type] || INSIGHT_ICONS.default}</span>
                    <div>
                      <p className="text-sm text-gray-700">{insight.insight_text}</p>
                      <p className="text-xs text-gray-400 mt-1 capitalize">{insight.category} · {new Date(insight.created_at).toLocaleTimeString()}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </main>
    </div>
  )
}
