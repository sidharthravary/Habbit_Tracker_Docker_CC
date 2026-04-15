const BASE = {
  auth: '/api/auth',
  users: '/api/users',
  habits: '/api/habits',
  tracking: '/api/tracking',
  analytics: '/api/analytics',
  notifications: '/api/notifications',
}

function getToken() {
  return localStorage.getItem('accessToken')
}

async function request(url, opts = {}) {
  const token = getToken()
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) }
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(url, { ...opts, headers })

  if (res.status === 401) {
    const refreshToken = localStorage.getItem('refreshToken')
    if (refreshToken) {
      const refreshRes = await fetch(`${BASE.auth}/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
      if (refreshRes.ok) {
        const data = await refreshRes.json()
        localStorage.setItem('accessToken', data.accessToken)
        headers['Authorization'] = `Bearer ${data.accessToken}`
        const retryRes = await fetch(url, { ...opts, headers })
        if (!retryRes.ok) throw new Error(await retryRes.text())
        return retryRes.json()
      }
    }
    localStorage.clear()
    window.location.href = '/login'
    return
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error(err.error || 'Request failed')
  }
  return res.json()
}

export const api = {
  // Auth
  register: (data) => request(`${BASE.auth}/register`, { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => request(`${BASE.auth}/login`, { method: 'POST', body: JSON.stringify(data) }),
  me: () => request(`${BASE.auth}/me`),

  // Habits
  getHabits: (category) => request(`${BASE.habits}${category && category !== 'all' ? `?category=${category}` : ''}`),
  createHabit: (data) => request(`${BASE.habits}`, { method: 'POST', body: JSON.stringify(data) }),
  updateHabit: (id, data) => request(`${BASE.habits}/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteHabit: (id) => request(`${BASE.habits}/${id}`, { method: 'DELETE' }),

  // Tracking
  logHabit: (data) => request(`${BASE.tracking}/log`, { method: 'POST', body: JSON.stringify(data) }),
  getTodayLogs: () => request(`${BASE.tracking}/today`),
  getHabitLogs: (habitId) => request(`${BASE.tracking}/logs/${habitId}`),
  getStreaks: () => request(`${BASE.tracking}/streaks`),
  getHistory: (days = 14) => request(`${BASE.tracking}/history?days=${days}`),

  // Analytics
  getAnalytics: (userId) => request(`${BASE.analytics}/${userId}`),
  refreshAnalytics: () => request(`${BASE.analytics}/refresh`, { method: 'POST' }),

  // Notifications
  getNotifications: () => request(`${BASE.notifications}`),
  markRead: (id) => request(`${BASE.notifications}/${id}/read`, { method: 'PUT' }),
  markAllRead: () => request(`${BASE.notifications}/read-all`, { method: 'PUT' }),
  triggerReminders: () => request(`${BASE.notifications}/trigger-reminders`, { method: 'POST' }),

  // User
  getProfile: () => request(`${BASE.users}/profile`),
  updateProfile: (data) => request(`${BASE.users}/profile`, { method: 'PUT', body: JSON.stringify(data) }),
}
