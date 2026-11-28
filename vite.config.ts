import { copyFileSync, mkdirSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

function joinPage(): Plugin {
  return {
    name: 'join-page',
    closeBundle() {
      mkdirSync('dist/join', { recursive: true })
      copyFileSync('dist/index.html', 'dist/join/index.html')
    },
  }
}

export default defineConfig({
  plugins: [react(), joinPage()],
})
