import { createRequire } from "module";
import * as path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const esbuild = require("esbuild");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "..");

const outDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(backendRoot, "dist-lambda");

const entryPoints = [
  "src/handlers/health.ts",
  "src/handlers/events.ts",
  "src/handlers/public.ts",
  "src/handlers/incidents.ts",
  "src/handlers/responders.ts",
  "src/handlers/auth.ts",
].map((rel) => path.join(backendRoot, rel));

await esbuild.build({
  entryPoints,
  outdir: path.join(outDir, "handlers"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  sourcemap: true,
  minify: false,
  logLevel: "info",
});
