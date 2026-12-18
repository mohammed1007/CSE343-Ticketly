import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, forward /api to the .NET API. In Docker, nginx does the same.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:5080' } },
});
