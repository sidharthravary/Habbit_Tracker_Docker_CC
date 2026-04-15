import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api/auth': { target: 'http://localhost:3001', rewrite: (path) => path.replace(/^\/api\/auth/, '/auth') },
      '/api/users': { target: 'http://localhost:3002', rewrite: (path) => path.replace(/^\/api\/users/, '/users') },
      '/api/habits': { target: 'http://localhost:3003', rewrite: (path) => path.replace(/^\/api\/habits/, '/habits') },
      '/api/tracking': { target: 'http://localhost:3004', rewrite: (path) => path.replace(/^\/api\/tracking/, '/tracking') },
      '/api/analytics': { target: 'http://localhost:3005', rewrite: (path) => path.replace(/^\/api\/analytics/, '/analytics') },
      '/api/notifications': { target: 'http://localhost:3006', rewrite: (path) => path.replace(/^\/api\/notifications/, '/notifications') },
    }
  }
})
