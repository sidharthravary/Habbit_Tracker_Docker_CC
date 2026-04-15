import React, { useState } from 'react'
import { api } from '../utils/api'

const CATEGORIES = [
  { id: 'sleep', label: 'Sleep', icon: '😴' },
  { id: 'exercise', label: 'Exercise', icon: '🏃' },
  { id: 'food', label: 'Food', icon: '🍎' },
  { id: 'water', label: 'Water', icon: '💧' },
  { id: 'mental', label: 'Mental', icon: '🧠' },
  { id: 'learning', label: 'Learning', icon: '📚' },
  { id: 'productivity', label: 'Productivity', icon: '⏱️' },
]

const CATEGORY_DEFAULTS = {
  sleep:        { unit: 'hours',    icon: '😴', color: '#6366f1', target: 8 },
  exercise:     { unit: 'session',  icon: '🏃', color: '#10b981', target: 1 },
  food:         { unit: 'meals',    icon: '🍎', color: '#f59e0b', target: 3 },
  water:        { unit: 'glasses',  icon: '💧', color: '#0ea5e9', target: 8 },
  mental:       { unit: 'minutes',  icon: '🧠', color: '#8b5cf6', target: 10 },
  learning:     { unit: 'minutes',  icon: '📚', color: '#ec4899', target: 30 },
  productivity: { unit: 'sessions', icon: '⏱️', color: '#f97316', target: 4 },
}

export default function AddHabitModal({ onClose, onCreated }) {
  const [form, setForm] = useState({
    name: '',
    category: 'exercise',
    description: '',
    target_value: '',
    target_unit: '',
    icon: '',
    color: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleCategoryChange = (cat) => {
    const def = CATEGORY_DEFAULTS[cat] || {}
    setForm(f => ({
      ...f,
      category: cat,
      target_unit: def.unit || '',
      icon: def.icon || '✅',
      color: def.color || '#000000',
      target_value: def.target || '',
    }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!form.name.trim()) return setError('Habit name is required')
    setLoading(true)
    try {
      const def = CATEGORY_DEFAULTS[form.category] || {}
      const created = await api.createHabit({
        ...form,
        target_value: parseFloat(form.target_value) || def.target || 1,
        target_unit: form.target_unit || def.unit,
        icon: form.icon || def.icon || '✅',
        color: form.color || def.color || '#000000',
      })
      if (window.__injectRabbitEvent) {
        window.__injectRabbitEvent('habit.created', 'habit-service', {
          habitId: created?.habit?.id,
          name: form.name,
          category: form.category,
        })
      }
      onCreated()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const def = CATEGORY_DEFAULTS[form.category] || {}

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="card w-full max-w-md fade-in">
        <div className="flex items-center justify-between p-5 border-b border-gray-50">
          <h2 className="font-semibold text-base">New Habit</h2>
          <button onClick={onClose} className="text-gray-300 hover:text-gray-600 text-xl leading-none transition">×</button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="bg-red-50 text-red-600 text-sm rounded-lg px-4 py-2.5">{error}</div>
          )}

          {/* Category picker */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-2 uppercase tracking-wide">Category</label>
            <div className="grid grid-cols-4 gap-2">
              {CATEGORIES.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategoryChange(cat.id)}
                  className={`flex flex-col items-center gap-1 py-2 rounded-xl text-xs transition border ${
                    form.category === cat.id
                      ? 'bg-black text-white border-black'
                      : 'bg-gray-50 text-gray-500 border-gray-100 hover:bg-gray-100'
                  }`}
                >
                  <span className="text-lg">{cat.icon}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Name */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wide">Habit Name</label>
            <input
              type="text"
              value={form.name}
              onChange={e => set('name', e.target.value)}
              placeholder={`e.g. ${def.icon || '✅'} Daily ${form.category}`}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-black/10 transition"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wide">Description (optional)</label>
            <input
              type="text"
              value={form.description}
              onChange={e => set('description', e.target.value)}
              placeholder="Brief description…"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-black/10 transition"
            />
          </div>

          {/* Target */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wide">Target</label>
              <input
                type="number"
                value={form.target_value}
                onChange={e => set('target_value', e.target.value)}
                placeholder={String(def.target || 1)}
                step="0.5"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-black/10 transition"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wide">Unit</label>
              <input
                type="text"
                value={form.target_unit}
                onChange={e => set('target_unit', e.target.value)}
                placeholder={def.unit || 'times'}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-black/10 transition"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-black text-white py-2.5 rounded-xl text-sm font-medium hover:bg-gray-800 transition disabled:opacity-50"
            >
              {loading ? 'Creating…' : 'Create Habit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
