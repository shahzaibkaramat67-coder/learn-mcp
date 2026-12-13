import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

const entries: Record<string, string> = {
  "orders-table": "widgets/orders-table.html",
  "sales-chart": "widgets/sales-chart.html",
  "order-form": "widgets/order-form.html",
};

const selected = process.env.WIDGET_ENTRY;
if (!selected || !entries[selected]) {
  throw new Error(`Set WIDGET_ENTRY to one of: ${Object.keys(entries).join(", ")}`);
}

export default defineConfig({
  publicDir: false,
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: "public",
    emptyOutDir: false,
    assetsInlineLimit: Number.POSITIVE_INFINITY,
    cssCodeSplit: false,
    rollupOptions: {
      input: entries[selected],
      output: { inlineDynamicImports: true },
    },
  },
});
