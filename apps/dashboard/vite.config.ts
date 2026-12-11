import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the dashboard calls the API through this proxy, so the login cookie is same-origin.
const api = process.env.API_URL ?? 'http://localhost:8787';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: true, proxy: { '/api': { target: api, changeOrigin: false }, '/uploads': api } },
});
