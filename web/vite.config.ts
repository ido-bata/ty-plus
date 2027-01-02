import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import webDeployment from "./deployment.json";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(root, "..");

export default defineConfig(({ mode }) => {
	const target = mode === "preview" ? "preview" : "production";
	const siteOrigin = webDeployment[target].origin;
	return {
		define: {
			"import.meta.env.VITE_TY_PLUS_SITE_ORIGIN": JSON.stringify(siteOrigin),
		},
		server: {
			port: Number(process.env.TY_PLUS_WEB_PORT ?? 3200),
		},
		preview: {
			port: Number(process.env.TY_PLUS_PREVIEW_PORT ?? 4173),
		},
		resolve: {
			alias: [
				{
					find: /^@ty-plus\/ui\/(.*)$/,
					replacement: `${path.join(repoRoot, "packages/ui/src")}/$1`,
				},
				{
					find: "@ty-plus/product",
					replacement: path.join(repoRoot, "src"),
				},
				{
					find: "@ty-plus/ui",
					replacement: path.join(repoRoot, "packages/ui/src/index.ts"),
				},
				{
					find: /^@\/styled-system\/(.*)$/,
					replacement: `${path.join(root, "styled-system")}/$1`,
				},
				{
					find: /^@styled-system\/(.*)$/,
					replacement: `${path.join(root, "styled-system")}/$1`,
				},
				// Catch-all for product (`src/`) modules imported via `@/…` —
				// must stay AFTER the `@/styled-system` entries above.
				{
					find: /^@\/(.*)$/,
					replacement: `${path.join(repoRoot, "src")}/$1`,
				},
			],
		},
		plugins: [
			// Cloudflare plugin must come first; it provides the workerd
			// environment that `vite dev` / `vite preview` and `cf deploy`
			// build on. See cloudflare.config.ts.
			// ast-grep-ignore: typescript-registered-long-form-token -- @cloudflare/vite-plugin option name (external contract)
			cloudflare({ viteEnvironment: { name: "ssr" } }),
			tanstackStart({
				// Prerender static public pages. The catalog and sitemap stay live.
				prerender: {
					enabled: true,
					crawlLinks: true,
					// Catalog-backed pages render live `/catalog/v1` data — baking them
					// into static HTML would freeze results at build time and make
					// the build depend on catalog availability. They stay SSR-only.
					// `/` qualifies too: its loader reads the live catalog shelf, so
					// publishes and revocations must reach visitors without a rebuild.
					filter: (page) =>
						page.path !== "/" &&
						!page.path.startsWith("/catalog") &&
						!["/dashboard", "/dashboard/", "/sitemap.xml"].includes(page.path),
				},
			}),
			viteReact(),
		],
	};
});
