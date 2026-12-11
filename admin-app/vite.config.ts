import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// لوحة إدارة PrimeView تُنشر تحت /primeview/admin/ (يبنيها GitHub Actions ويضعها بجانب الموقع، انظر .github/workflows/deploy.yml)
export default defineConfig({
  base: '/primeview/admin/',
  plugins: [react()],
  // نقرأ المحتوى الافتراضي للموقع من ‎../js/content.js: مصدر واحد للموقع وللوحة
  server: { fs: { allow: ['..'] } },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
  },
})
