import React, { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { api } from '../utils/api'

const navItems = [
  { path: '/', icon: '🏠', label: 'Dashboard' },
  { path: '/analytics', icon: '📊', label: 'Analytics' },
  { path: '/events', icon: '🐇', label: 'Live Events' },
]

export default function Sidebar() {
  const { user, logout } = useAuth()
  const loc = useLocation()
  const [notifCount, setNotifCount] = useState(0)

  useEffect(() => {
    api.getNotifications()
      .then(d => setNotifCount(d?.unread || 0))
      .catch(() => {})
    const iv = setInterval(() => {
      api.getNotifications()
        .then(d => setNotifCount(d?.unread || 0))
        .catch(() => {})
    }, 30000)
    return () => clearInterval(iv)
  }, [])

  return (
    <aside className="w-56 min-h-screen bg-white border-r border-gray-100 flex flex-col py-6 px-4 shrink-0">
      {/* Logo */}
      <div className="flex items-center gap-2 mb-8 px-2">
        <span className="text-2xl">🌱</span>
        <span className="font-bold text-lg tracking-tight">HabitFlow</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-1">
        {navItems.map(item => (
          <Link
            key={item.path}
            to={item.path}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
              loc.pathname === item.path
                ? 'bg-black text-white'
                : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
            }`}
          >
            <span className="text-base">{item.icon}</span>
            <span>{item.label}</span>
            {item.path === '/events' && notifCount > 0 && (
              <span className="ml-auto bg-red-500 text-white text-xs rounded-full px-1.5 py-0.5 min-w-[18px] text-center">
                {notifCount}
              </span>
            )}
          </Link>
        ))}
      </nav>

      {/* User */}
      <div className="border-t border-gray-100 pt-4 mt-4">
        <div className="flex items-center gap-3 px-2 mb-3">
          <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-lg">
            {user?.avatar || '🧑'}
          </div>
          <div className="overflow-hidden">
            <p className="text-sm font-medium truncate">{user?.name || 'User'}</p>
            <p className="text-xs text-gray-400 truncate">{user?.email}</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="w-full text-left px-3 py-2 text-sm text-gray-400 hover:text-gray-700 hover:bg-gray-50 rounded-xl transition"
        >
          Sign out
        </button>
      </div>
    </aside>
  )
}
