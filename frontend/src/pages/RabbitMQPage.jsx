import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { api } from '../utils/api'
import Sidebar from '../components/Sidebar'

const EVENT_COLORS = {
  'user.created':       { bg: 'bg-purple-50',  border: 'border-purple-200',  dot: 'bg-purple-400',  text: 'text-purple-700' },
  'habit.created':      { bg: 'bg-blue-50',    border: 'border-blue-200',    dot: 'bg-blue-400',    text: 'text-blue-700'   },
  'habit.updated':      { bg: 'bg-indigo-50',  border: 'border-indigo-200',  dot: 'bg-indigo-400',  text: 'text-indigo-700' },
  'tracking.logged':    { bg: 'bg-green-50',   border: 'border-green-200',   dot: 'bg-green-400',   text: 'text-green-700'  },
  'habit.missed':       { bg: 'bg-red-50',     border: 'border-red-200',     dot: 'bg-red-400',     text: 'text-red-700'    },
  'reminder.triggered': { bg: 'bg-amber-50',   border: 'border-amber-200',   dot: 'bg-amber-400',   text: 'text-amber-700'  },
}

const EVENT_ICONS = {
  'user.created':       '👤',
  'habit.created':      '✨',
  'habit.updated':      '✏️',
  'tracking.logged':    '✅',
  'habit.missed':       '⚠️',
  'reminder.triggered': '🔔',
}

const SERVICE_COLORS = {
  'auth-service':         'text-purple-600',
  'habit-service':        'text-blue-600',
  'tracking-service':     'text-green-600',
  'notification-service': 'text-amber-600',
  'analytics-service':    'text-indigo-600',
}

const SERVICES = [
  { name: 'auth-service',         port: 3001, icon: '🔐', desc: 'Authentication' },
  { name: 'user-service',         port: 3002, icon: '👤', desc: 'User Management' },
  { name: 'habit-service',        port: 3003, icon: '🎯', desc: 'Habit CRUD' },
  { name: 'tracking-service',     port: 3004, icon: '📊', desc: 'Log Tracking' },
  { name: 'analytics-service',    port: 3005, icon: '🧠', desc: 'Pattern Analysis' },
  { name: 'notification-service', port: 3006, icon: '🔔', desc: 'Notifications' },
]

let idCounter = 0

export default function RabbitMQPage() {
  const { user } = useAuth()
  const [events, setEvents] = useState([])
  const [paused, setPaused] = useState(false)
  const [filter, setFilter] = useState('all')
  const [serviceStatuses, setServiceStatuses] = useState({})
  const [notifications, setNotifications] = useState([])
  const [stats, setStats] = useState({ total: 0, byType: {} })
  const pausedRef = useRef(false)
  const listRef = useRef(null)

  pausedRef.current = paused

  // Simulate RabbitMQ event stream by polling notifications and synthesising events
  const pollEvents = useCallback(async () => {
    if (pausedRef.current) return
    try {
      const data = await api.getNotifications()
      const notifs = data.notifications || []
      setNotifications(notifs)

      // Convert new notifications into synthetic event stream entries
      setEvents(prev => {
        const existingIds = new Set(prev.map(e => e.notifId))
        const newEvents = []

        for (const n of notifs.slice(0, 10)) {
          if (existingIds.has(n.id)) continue
          // Map notification type to RabbitMQ event type
          let routingKey = 'tracking.logged'
          if (n.type === 'reminder') routingKey = 'reminder.triggered'
          else if (n.type === 'streak') routingKey = 'tracking.logged'

          newEvents.push({
            id: ++idCounter,
            notifId: n.id,
            routingKey,
            source: 'tracking-service',
            payload: {
              userId: user?.id,
              habitName: n.habit_name || 'Unknown',
              title: n.title,
              message: n.message,
            },
            timestamp: n.created_at,
            exchange: 'habit.events',
          })
        }

        if (newEvents.length === 0) return prev
        const merged = [...newEvents, ...prev].slice(0, 100)
        return merged
      })
    } catch {}
  }, [user])

  // Also inject synthetic events when user does actions
  const injectEvent = useCallback((routingKey, source, payload) => {
    if (pausedRef.current) return
    const evt = {
      id: ++idCounter,
      notifId: null,
      routingKey,
      source,
      payload,
      timestamp: new Date().toISOString(),
      exchange: 'habit.events',
    }
    setEvents(prev => [evt, ...prev].slice(0, 100))
    setStats(s => ({
      total: s.total + 1,
      byType: { ...s.byType, [routingKey]: (s.byType[routingKey] || 0) + 1 },
    }))
    // Auto-scroll
    setTimeout(() => {
      if (listRef.current) listRef.current.scrollTop = 0
    }, 50)
  }, [])

  // Expose inject to window so other components can call it
  useEffect(() => {
    window.__injectRabbitEvent = injectEvent
    return () => { delete window.__injectRabbitEvent }
  }, [injectEvent])

  const SERVICE_HEALTH_PATHS = {
    'auth-service':         '/auth/health',
    'user-service':         '/users/health',
    'habit-service':        '/habits/health',
    'tracking-service':     '/tracking/health',
    'analytics-service':    '/analytics/health',
    'notification-service': '/notifications/health',
  }

  // Check service health
  const checkServices = useCallback(async () => {
    const statuses = {}
    await Promise.all(SERVICES.map(async svc => {
      try {
        const path = SERVICE_HEALTH_PATHS[svc.name]
        const res = await fetch(path, { signal: AbortSignal.timeout(3000) })
        statuses[svc.name] = res.ok ? 'up' : 'down'
      } catch {
        statuses[svc.name] = 'down'
      }
    }))
    setServiceStatuses(statuses)
  }, [])

  // Seed some initial demo events on load
  useEffect(() => {
    const demoEvents = [
      { routingKey: 'user.created',    source: 'auth-service',    payload: { userId: user?.id, email: user?.email, name: user?.name } },
      { routingKey: 'habit.created',   source: 'habit-service',   payload: { userId: user?.id, name: 'Sleep 8 Hours',    category: 'sleep' } },
      { routingKey: 'habit.created',   source: 'habit-service',   payload: { userId: user?.id, name: 'Morning Exercise', category: 'exercise' } },
      { routingKey: 'habit.created',   source: 'habit-service',   payload: { userId: user?.id, name: 'Drink Water',      category: 'water' } },
      { routingKey: 'reminder.triggered', source: 'notification-service', payload: { userId: user?.id, habitName: 'Morning Exercise', category: 'exercise' } },
    ]
    let delay = 0
    for (const e of demoEvents) {
      setTimeout(() => injectEvent(e.routingKey, e.source, e.payload), delay)
      delay += 300
    }
    checkServices()
    const pollInterval = setInterval(pollEvents, 5000)
    const healthInterval = setInterval(checkServices, 15000)
    return () => { clearInterval(pollInterval); clearInterval(healthInterval) }
  }, [])

  const handleTriggerReminders = async () => {
    try {
      const data = await api.triggerReminders()
      for (const h of data.habits || []) {
        injectEvent('reminder.triggered', 'notification-service', {
          userId: user?.id, habitId: h.id, habitName: h.name, category: h.category,
        })
      }
    } catch (e) { console.error(e) }
  }

  const handleRefreshAnalytics = async () => {
    try {
      await api.refreshAnalytics()
      injectEvent('tracking.logged', 'analytics-service', { userId: user?.id, action: 'pattern_analysis_complete' })
    } catch {}
  }

  const filtered = filter === 'all' ? events : events.filter(e => e.routingKey === filter)

  const allTypes = [
    'all', 'user.created', 'habit.created', 'habit.updated',
    'tracking.logged', 'habit.missed', 'reminder.triggered',
  ]

  return (
    <div className="flex min-h-screen bg-[#f5f5f5]">
      <Sidebar />
      <main className="flex-1 p-6 overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold">Live Event Stream</h1>
              {!paused && (
                <span className="flex items-center gap-1.5 text-xs text-green-600 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 pulse-dot"></span>
                  Live
                </span>
              )}
            </div>
            <p className="text-sm text-gray-400 mt-0.5">
              RabbitMQ • Exchange: <span className="font-mono text-gray-600">habit.events</span> • Topic routing
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleTriggerReminders}
              className="px-3 py-2 bg-white rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-50 transition card"
            >
              🔔 Trigger Reminders
            </button>
            <button
              onClick={handleRefreshAnalytics}
              className="px-3 py-2 bg-white rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-50 transition card"
            >
              🧠 Run Analytics
            </button>
            <button
              onClick={() => setPaused(p => !p)}
              className={`px-4 py-2 rounded-xl text-xs font-medium transition ${
                paused ? 'bg-black text-white' : 'bg-white text-gray-600 card hover:bg-gray-50'
              }`}
            >
              {paused ? '▶ Resume' : '⏸ Pause'}
            </button>
            <button
              onClick={() => setEvents([])}
              className="px-3 py-2 bg-white rounded-xl text-xs font-medium text-gray-500 hover:bg-gray-50 transition card"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 mb-5">
          {/* Service status panel */}
          <div className="card p-4 col-span-1">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Microservices</p>
            <div className="space-y-2">
              {SERVICES.map(svc => {
                const status = serviceStatuses[svc.name] || 'up'
                return (
                  <div key={svc.name} className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${status === 'up' ? 'bg-green-400' : 'bg-red-400'}`} />
                    <span className="text-sm">{svc.icon}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{svc.desc}</p>
                      <p className="text-xs text-gray-400">:{svc.port}</p>
                    </div>
                    <span className={`text-xs ${status === 'up' ? 'text-green-500' : 'text-red-500'}`}>
                      {status}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Stats */}
          <div className="card p-4 col-span-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Event Counters</p>
            <div className="grid grid-cols-3 gap-3">
              {Object.entries(EVENT_ICONS).map(([type, icon]) => {
                const count = events.filter(e => e.routingKey === type).length
                const cfg = EVENT_COLORS[type] || {}
                return (
                  <div key={type} className={`rounded-xl p-3 border ${cfg.bg} ${cfg.border}`}>
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-base">{icon}</span>
                      <span className={`text-lg font-bold ${cfg.text}`}>{count}</span>
                    </div>
                    <p className={`text-xs font-mono ${cfg.text} opacity-80`}>{type}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 flex-wrap mb-4">
          {allTypes.map(t => (
            <button
              key={t}
              onClick={() => setFilter(t)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                filter === t
                  ? 'bg-black text-white'
                  : 'bg-white text-gray-500 hover:bg-gray-50 border border-gray-100'
              }`}
            >
              {t === 'all' ? `All (${events.length})` : `${EVENT_ICONS[t]} ${t}`}
            </button>
          ))}
        </div>

        {/* Event stream */}
        <div ref={listRef} className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="card p-10 text-center">
              <p className="text-3xl mb-3">🐇</p>
              <p className="text-sm text-gray-400">No events yet. Log a habit to see real-time events!</p>
            </div>
          ) : (
            filtered.map(evt => {
              const cfg = EVENT_COLORS[evt.routingKey] || { bg: 'bg-gray-50', border: 'border-gray-200', dot: 'bg-gray-400', text: 'text-gray-700' }
              const srcColor = SERVICE_COLORS[evt.source] || 'text-gray-500'
              return (
                <div key={evt.id} className={`rounded-xl border p-3.5 fade-in ${cfg.bg} ${cfg.border}`}>
                  <div className="flex items-start gap-3">
                    <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${cfg.dot}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-xs font-semibold font-mono ${cfg.text}`}>
                          {EVENT_ICONS[evt.routingKey]} {evt.routingKey}
                        </span>
                        <span className="text-gray-300 text-xs">→</span>
                        <span className={`text-xs font-medium ${srcColor}`}>{evt.source}</span>
                        <span className="text-xs text-gray-400 ml-auto">
                          {new Date(evt.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="mt-1.5 text-xs text-gray-500 font-mono bg-white/60 rounded-lg px-3 py-2 overflow-x-auto">
                        <span className="text-gray-400">exchange:</span> <span className="text-gray-700">habit.events</span>
                        {' '}<span className="text-gray-400">routing_key:</span> <span className={cfg.text}>{evt.routingKey}</span>
                        <br />
                        {Object.entries(evt.payload || {}).slice(0, 4).map(([k, v]) => (
                          <span key={k}>
                            <span className="text-gray-400">{k}:</span>{' '}
                            <span className="text-gray-700">{String(v).slice(0, 40)}</span>{' '}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* RabbitMQ management link */}
        <div className="mt-4 card p-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">RabbitMQ Management Console</p>
            <p className="text-xs text-gray-400">View queues, bindings and live message rates</p>
          </div>
          <a
            href="http://localhost:15672"
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 bg-black text-white rounded-xl text-xs font-medium hover:bg-gray-800 transition"
          >
            Open Console →
          </a>
        </div>

      </main>
    </div>
  )
}
