import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative base so the built UI works under Home Assistant ingress path prefixes.
  base: './',
  plugins: [react()],
  server: {
    // JARDIN_API points a second dev UI at a test server (e.g. one with a copy of the data).
    proxy: { '/api': process.env.JARDIN_API ?? 'http://localhost:8787' },
  },
  worker: { format: 'es' },
});
