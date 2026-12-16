import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import svgr from 'vite-plugin-svgr';

// `npm run build` writes the page into the Python package, which serves it at /ui/.
// `npm run dev` proxies /api to a running server: AOM_URL=http://host:8780/<token> npm run dev
const target = process.env.AOM_URL ?? 'http://127.0.0.1:8780';

export default defineConfig({
	base: './',
	plugins: [react(), svgr({ svgrOptions: { svgo: false } })],
	resolve: { alias: { '@': fileURLToPath(new URL('./src/nv', import.meta.url)) } },
	build: {
		outDir: fileURLToPath(new URL('../src/auto_ontology_mcp/web', import.meta.url)),
		emptyOutDir: true,
		chunkSizeWarningLimit: 1500,
	},
	server: {
		proxy: {
			'/api': { target, changeOrigin: true, rewrite: (p) => new URL(target).pathname.replace(/\/$/, '') + p },
		},
	},
});
