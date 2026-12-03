import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { installDevDemoApi } from './dev/demo-api.ts';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: 'businessos-local-demo-api', configureServer: installDevDemoApi },
  ],
});
