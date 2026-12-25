import { defineConfig } from "vite";

// Served from https://aijobs1.in/welcome/ . Absolute base so /welcome (no slash) also works.
export default defineConfig({ base: "/welcome/", build: { chunkSizeWarningLimit: 800 } });
