import type { UserConfig } from "vite";
import { fileURLToPath } from "node:url";
import routerConfig from "./tsr.config.json" with { type: "json" };
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import tailwind from "@tailwindcss/vite";
export default {
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  root: "apps/web",
  build: { outDir: "../../dist", emptyOutDir: true },
  plugins: [tanstackRouter(routerConfig), tailwind()],
} satisfies UserConfig;
