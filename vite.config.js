import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from phones on the same Wi-Fi for QR testing
    proxy: { '/api': 'http://localhost:3001' },
  },
});
