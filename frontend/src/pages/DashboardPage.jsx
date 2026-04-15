import React, { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { api } from '../utils/api'
import Sidebar from '../components/Sidebar'
import HabitCard from '../components/HabitCard'
import AddHabitModal from '../components/AddHabitModal'

const CATEGORIES = [
  { id: 'all',          label: 'All',          icon: '✦' },
  { id: 'sleep',        label: 'Sleep',        icon: '😴' },
  { id: 'exercise',     label: 'Exercise',     icon: '🏃' },
  { id: 'food',         label: 'Food',         icon: '🍎' },
  { id: 'water',        label: 'Water',        icon: '💧' },
  { id: 'mental',       label: 'Mental',       icon: '🧠' },
  { id: 'learning',     label: 'Learning',     icon: '📚' },
  { id: 'productivity', label: 'Productivity', icon: '⏱️' },
]

export default function DashboardPage() {
  const { user } = useAuth()
  const [category, setCategory] = useState('all')
  const [habits, setHabits] = useState([])
  const [todayLogs, setTodayLogs] = useState({})
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [healthScore, setHealthScore] = useState(0)
  const [notifications, setNotifications] = useState([])

  const loadData = useCallback(async () => {
    try {
      const [habitsData, todayData] = await Promise.all([
        api.getHabits(category),
        api.getTodayLogs(),
      ])
      setHabits(habitsData.habits || [])
      const logsMap = {}
      for (const log of todayData.logs || []) logsMap[log.habit_id] = log
      setTodayLogs(logsMap)
      const total = habitsData.habits?.length || 0
      const done = Object.keys(logsMap).length
      setHealthScore(total > 0 ? Math.round((done / total) * 100) : 0)
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }, [category])

  const loadNotifications = useCallback(async () => {
    try {
      const data = await api.getNotifications()
      setNotifications((data.notifications || []).filter(n => !n.is_read).slice(0, 3))
    } catch {}
  }, [])

  useEffect(() => { loadData() }, [loadData])
  useEffect(() => { loadNotifications() }, [loadNotifications])

  const completedCount = Object.keys(todayLogs).length
  const totalCount = habits.length
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

  const dismissNotif = async (id) => {
    await api.markRead(id).catch(() => {})
    setNotifications(n => n.filter(x => x.id !== id))
  }

  return (
    <div className="flex min-h-screen bg-[#f5f5f5]">
      <Sidebar />

      <main className="flex-1 p-6 overflow-y-auto">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-bold">Good {getGreeting()}, {user?.name?.split(' ')[0]} 👋</h1>
            <p className="text-sm text-gray-400 mt-0.5">{today}</p>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/events"
              className="flex items-center gap-2 px-3 py-2 bg-white rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-50 transition card">
              <span className="w-2 h-2 rounded-full bg-green-400 pulse-dot"></span>
              Live Events
            </Link>
            <button
              onClick={() => setShowAdd(true)}
              className="bg-black text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-gray-800 transition"
            >
              + New Habit
            </button>
          </div>
        </div>

        {/* Notifications banner */}
        {notifications.length > 0 && (
          <div className="mb-4 space-y-2">
            {notifications.map(n => (
              <div key={n.id} className="flex items-center justify-between bg-amber-50 border border-amber-100 rounded-xl px-4 py-2.5 text-sm fade-in">
                <span>{n.title}</span>
                <button onClick={() => dismissNotif(n.id)} className="text-amber-400 hover:text-amber-600 ml-4 text-lg leading-none">×</button>
              </div>
            ))}
          </div>
        )}

        {/* Stats row */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="card p-4">
            <p className="text-xs text-gray-400 mb-1">Today's Score</p>
            <div className="flex items-end gap-1">
              <span className="text-3xl font-bold">{healthScore}</span>
              <span className="text-gray-400 text-sm mb-1">/ 100</span>
            </div>
            <div className="mt-2 bg-gray-100 rounded-full h-1.5 overflow-hidden">
              <div className="h-full bg-black rounded-full transition-all duration-700" style={{ width: `${healthScore}%` }} />
            </div>
          </div>
          <div className="card p-4">
            <p className="text-xs text-gray-400 mb-1">Completed</p>
            <div className="flex items-end gap-1">
              <span className="text-3xl font-bold">{completedCount}</span>
              <span className="text-gray-400 text-sm mb-1">/ {totalCount}</span>
            </div>
            <p className="text-xs text-gray-400 mt-2">habits today</p>
          </div>
          <div className="card p-4">
            <p className="text-xs text-gray-400 mb-1">Remaining</p>
            <span className="text-3xl font-bold">{Math.max(0, totalCount - completedCount)}</span>
            <p className="text-xs text-gray-400 mt-2">to log today</p>
          </div>
        </div>

        {/* Category toggle */}
        <div className="flex gap-2 flex-wrap mb-5">
          {CATEGORIES.map(cat => (
            <button
              key={cat.id}
              onClick={() => setCategory(cat.id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                category === cat.id
                  ? 'bg-black text-white shadow-sm'
                  : 'bg-white text-gray-500 hover:bg-gray-50 border border-gray-100'
              }`}
            >
              <span>{cat.icon}</span>
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        {/* Habits list */}
        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-300 text-3xl">⟳</div>
        ) : habits.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="text-3xl mb-3">🌱</p>
            <p className="text-gray-500 text-sm">No habits in this category yet.</p>
            <button
              onClick={() => setShowAdd(true)}
              className="mt-4 bg-black text-white px-5 py-2 rounded-xl text-sm font-medium hover:bg-gray-800 transition"
            >
              Add a Habit
            </button>
          </div>
        ) : (
          <div className="space-y-3 fade-in">
            {habits.map(habit => (
              <HabitCard
                key={habit.id}
                habit={habit}
                todayLog={todayLogs[habit.id]}
                onLogged={loadData}
              />
            ))}
          </div>
        )}
      </main>

      {showAdd && (
        <AddHabitModal
          onClose={() => setShowAdd(false)}
          onCreated={() => { setShowAdd(false); loadData() }}
        />
      )}
    </div>
  )
}

function getGreeting() {
  const h = new Date().getHours()
  if (h < 12) return 'morning'
  if (h < 18) return 'afternoon'
  return 'evening'
}
