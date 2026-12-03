import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { installDevDemoApi } from './dev/demo-api.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const productionApiTarget = env.BUSINESSOS_API_TARGET;
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(!productionApiTarget ? [{ name: 'businessos-local-demo-api', configureServer: installDevDemoApi }] : []),
    ],
    server: productionApiTarget ? {
      proxy: { '/api/v1': { target: productionApiTarget, changeOrigin: false } },
    } : undefined,
  };
});
