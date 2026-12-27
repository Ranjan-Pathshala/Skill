import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      {
        name: 'stamp-online-build-id',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distIndex = path.resolve(import.meta.dirname, 'dist', 'index.html');
          if (fs.existsSync(distIndex)) {
            const buildStamp = Date.now().toString(36);
            const rawHtml = fs.readFileSync(distIndex, 'utf8');
            const stamped = /<meta\s+name="rp-build-id"\s+content="[^"]*"\s*\/?>/i.test(rawHtml)
              ? rawHtml.replace(/(<meta\s+name="rp-build-id"\s+content=")[^"]*(")/i, `$1${buildStamp}$2`)
              : rawHtml.replace('</head>', `<meta name="rp-build-id" content="${buildStamp}">\n</head>`);
            fs.writeFileSync(distIndex, stamped, 'utf8');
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
      emptyOutDir: true,
      target: 'es2022',
      sourcemap: false,
      minify: 'oxc',
      cssMinify: true,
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
              id.includes('node_modules/pdf-lib') ||
              id.includes('node_modules/@pdf-lib') ||
              id.includes('node_modules/pako')
            ) {
              return 'vendor-pdf-lib';
            }
            if (
              id.includes('node_modules/html2canvas') ||
              id.includes('node_modules/dompurify') ||
              id.includes('node_modules/canvg')
            ) {
              return 'vendor-html2canvas';
            }
            if (id.includes('/src/features/feesAndBilling')) return 'chunk-fees';
            if (
              id.includes('/src/features/weakVaultAndPlanner') ||
              id.includes('/src/features/communityAndAnalytics')
            ) {
              return 'chunk-engagement';
            }
            if (
              id.includes('/src/features/adminPanel') ||
              id.includes('/src/features/apiAndCore') ||
              id.includes('/src/features/authAndNavigation') ||
              id.includes('/src/features/dashboardAndProfile') ||
              id.includes('/src/features/cbtArena') ||
              id.includes('/src/features/mediaAndDictation') ||
              id.includes('/src/features/typingAndEvaluation') ||
              id.includes('/src/features/videoAndTutor')
            ) {
              return 'chunk-app';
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
