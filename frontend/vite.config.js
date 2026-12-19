import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const demo = loadEnv(mode, process.cwd()).VITE_DEMO_MODE === "true";
  return {
    server: {
      host: "127.0.0.1",
      proxy: demo ? {} : { "/api": "http://127.0.0.1:3000" },
    },
  };
});
