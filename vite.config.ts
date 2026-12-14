import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const distSwPath = path.resolve(distDir, 'sw.js');
          if (fs.existsSync(distSwPath)) {
            const buildStamp = Date.now().toString(36);
            const rawSw = fs.readFileSync(distSwPath, 'utf8');
            const stampedSw = rawSw.replace(
              /const CACHE_VERSION\s*=\s*'rp-skill-v\d+-[^']*';/,
              `const CACHE_VERSION = 'rp-skill-v8-${buildStamp}';`
            );
            fs.writeFileSync(distSwPath, stampedSw, 'utf8');
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      cssCodeSplit: true,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/jspdf') ||
              id.includes('node_modules/fflate')
            ) {
              return 'vendor-jspdf';
            }
            if (
              id.includes('node_modules/html2canvas') ||
              id.includes('node_modules/dompurify') ||
              id.includes('node_modules/canvg')
            ) {
              return 'vendor-html2canvas';
            }
            if (id.includes('/src/features/bookStore')) return 'chunk-books';
            if (id.includes('/src/features/adminPanel')) return 'chunk-admin';
            if (id.includes('/src/features/cbtArena')) return 'chunk-cbt';
            if (id.includes('/src/features/mediaAndDictation')) return 'chunk-media-dictation';
            if (id.includes('/src/features/typingAndEvaluation')) return 'chunk-typing-eval';
            if (id.includes('/src/features/videoAndTutor')) return 'chunk-video-tutor';
            if (id.includes('/src/features/feesAndBilling')) return 'chunk-fees';
            if (
              id.includes('/src/features/weakVaultAndPlanner') ||
              id.includes('/src/features/communityAndAnalytics')
            ) {
              return 'chunk-engagement';
            }
            if (id.includes('/src/templates/')) return 'chunk-templates';
            if (id.includes('/src/core/') || id.includes('/src/utils/')) return 'chunk-core';
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
