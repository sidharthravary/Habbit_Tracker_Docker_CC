import React, { useState, useEffect } from 'react'
import { api } from '../utils/api'

const CATEGORY_CONFIG = {
  sleep:       { unit: 'hrs',      inputType: 'number', step: 0.5, placeholder: '7.5' },
  exercise:    { unit: 'done',     inputType: 'toggle' },
  water:       { unit: 'glasses',  inputType: 'counter' },
  food:        { unit: 'meals',    inputType: 'number', step: 1, placeholder: '3' },
  mental:      { unit: 'min',      inputType: 'number', step: 5, placeholder: '10' },
  learning:    { unit: 'min',      inputType: 'number', step: 5, placeholder: '30' },
  productivity:{ unit: 'sessions', inputType: 'number', step: 1, placeholder: '4' },
}

function MiniBar({ value, max }) {
  const pct = Math.min((value / max) * 100, 100)
  return (
    <div className="flex-1 bg-gray-100 rounded-full h-1.5 overflow-hidden">
      <div
        className="h-full bg-black rounded-full transition-all duration-500"
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export default function HabitCard({ habit, todayLog, onLogged }) {
  const [expanded, setExpanded] = useState(false)
  const [logs, setLogs] = useState([])
  const [streak, setStreak] = useState(0)
  const [value, setValue] = useState('')
  const [counter, setCounter] = useState(todayLog?.value || 0)
  const [logging, setLogging] = useState(false)
  const [done, setDone] = useState(!!todayLog)

  const cfg = CATEGORY_CONFIG[habit.category] || { unit: '', inputType: 'number', step: 1, placeholder: '1' }
  const isLogged = !!todayLog

  useEffect(() => {
    if (expanded && logs.length === 0) {
      api.getHabitLogs(habit.id)
        .then(d => { setLogs(d.logs || []); setStreak(d.streak || 0) })
        .catch(() => {})
    }
  }, [expanded])

  const log = async (logValue) => {
    setLogging(true)
    try {
      const result = await api.logHabit({ habit_id: habit.id, value: logValue })
      setDone(true)
      // Emit real-time event into Live Events page
      if (window.__injectRabbitEvent) {
        window.__injectRabbitEvent('tracking.logged', 'tracking-service', {
          habitId: habit.id,
          habitName: habit.name,
          category: habit.category,
          value: logValue,
          streak: result?.streak || 0,
        })
      }
      onLogged && onLogged()
      // Refresh logs if expanded
      if (expanded) {
        const d = await api.getHabitLogs(habit.id)
        setLogs(d.logs || [])
        setStreak(d.streak || 0)
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLogging(false)
    }
  }

  const renderInput = () => {
    if (cfg.inputType === 'toggle') {
      return (
        <button
          onClick={() => !isLogged && log(1)}
          disabled={isLogged || logging}
          className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
            isLogged
              ? 'bg-green-50 text-green-600 border border-green-200'
              : 'bg-black text-white hover:bg-gray-800'
          }`}
        >
          {isLogged ? '✓ Done' : 'Mark Done'}
        </button>
      )
    }
    if (cfg.inputType === 'counter') {
      const target = habit.target_value || 8
      return (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400">{counter}/{target}</span>
          <button
            onClick={() => { const v = counter + 1; setCounter(v); log(v) }}
            disabled={logging}
            className="w-7 h-7 rounded-full bg-black text-white text-lg flex items-center justify-center hover:bg-gray-800 transition disabled:opacity-50"
          >
            +
          </button>
        </div>
      )
    }
    return (
      <div className="flex items-center gap-2">
        <input
          type="number"
          step={cfg.step}
          value={value}
          onChange={e => setValue(e.target.value)}
          placeholder={cfg.placeholder}
          className="w-20 border border-gray-200 rounded-lg px-2 py-1 text-sm text-center outline-none focus:ring-2 focus:ring-black/10"
        />
        <button
          onClick={() => value && log(parseFloat(value))}
          disabled={!value || logging}
          className="px-3 py-1.5 bg-black text-white rounded-lg text-xs font-medium hover:bg-gray-800 transition disabled:opacity-40"
        >
          {logging ? '…' : 'Log'}
        </button>
      </div>
    )
  }

  const progress = todayLog?.value && habit.target_value
    ? Math.min(todayLog.value / habit.target_value, 1)
    : (isLogged ? 1 : 0)

  return (
    <div className={`card p-4 transition-all duration-200 ${done ? 'opacity-90' : ''}`}>
      {/* Header row */}
      <div className="flex items-center gap-3">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
          style={{ background: habit.color + '18' }}
        >
          {habit.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold truncate">{habit.name}</p>
            {isLogged && <span className="text-green-500 text-xs">✓</span>}
          </div>
          <p className="text-xs text-gray-400 truncate">
            Target: {habit.target_value} {habit.target_unit || cfg.unit}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {renderInput()}
          <button
            onClick={() => setExpanded(e => !e)}
            className="text-gray-300 hover:text-gray-600 transition text-lg"
          >
            {expanded ? '▲' : '▼'}
          </button>
        </div>
      </div>

      {/* Progress bar */}
      {progress > 0 && (
        <div className="mt-3 flex items-center gap-2">
          <MiniBar value={progress * 100} max={100} />
          <span className="text-xs text-gray-400 shrink-0">{Math.round(progress * 100)}%</span>
        </div>
      )}

      {/* Expanded section */}
      {expanded && (
        <div className="mt-4 pt-4 border-t border-gray-50 fade-in space-y-3">
          <div className="flex items-center gap-4 text-xs text-gray-500">
            <span>🔥 <strong className="text-gray-800">{streak}</strong> day streak</span>
            <span>📅 {logs.length} logs</span>
          </div>

          {/* Last 5 logs */}
          {logs.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Recent Logs</p>
              {logs.slice(0, 5).map(log => (
                <div key={log.id} className="flex justify-between items-center py-1 text-xs">
                  <span className="text-gray-500">
                    {new Date(log.logged_date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                  </span>
                  <span className="font-medium">
                    {log.value} {habit.target_unit || cfg.unit}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Description */}
          {habit.description && (
            <p className="text-xs text-gray-400 italic">{habit.description}</p>
          )}
        </div>
      )}
    </div>
  )
}
