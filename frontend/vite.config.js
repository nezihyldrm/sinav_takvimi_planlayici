import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              debugName: 'vendors',
              name(moduleId) {
                if (moduleId.includes('node_modules/@supabase')) return 'vendor-supabase'
                if (moduleId.includes('node_modules/react')) return 'vendor-react'
                if (moduleId.includes('node_modules/lucide-react')) return 'vendor-icons'
                return null
              },
            },
          ],
        },
      },
    },
  },
})
