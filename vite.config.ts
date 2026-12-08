import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { aiAssistPlugin } from "./server/aiAssist.ts";

// Relative base so the built app also works from a sub-path or a file host.
// The AI endpoint is served by `vite dev` / `vite preview` only; a static build has no AI assist.
export default defineConfig({ base: "./", plugins: [react(), aiAssistPlugin()] });
