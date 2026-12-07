import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// GitHub Pages serves static files only, so /login needs its own index.html.
// It is the owner's sign-in page: no public content, and search engines are told not to list it.
const ownerLoginPage = () => ({
  name: "owner-login-page",
  closeBundle() {
    const out = resolve("dist"),
      page = readFileSync(resolve(out, "index.html"), "utf8")
        .replace(/<!--prerender-->[\s\S]*<!--\/prerender-->/, "")
        .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
        .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex,nofollow" />')
        .replace(/<title>[^<]*<\/title>/, "<title>Owner sign-in | Nigam's Turf</title>");
    mkdirSync(resolve(out, "login"), { recursive: true });
    writeFileSync(resolve(out, "login/index.html"), page);
  },
});

export default defineConfig({
  plugins: [ownerLoginPage()],
  build: {
    rollupOptions: {
      output: {
        // React changes rarely, so it gets its own file that browsers keep cached across site updates.
        manualChunks: (id) => (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id) ? "react" : undefined),
      },
    },
  },
});
