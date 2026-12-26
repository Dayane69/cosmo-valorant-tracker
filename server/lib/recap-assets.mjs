// Fichiers dont le rendu des récaps a besoin : les polices et le moteur resvg.
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const FONT_DIRS = [join(here, "..", "assets", "fonts"), join(process.cwd(), "server", "assets", "fonts")];

export function readFont(file) {
  for (const d of FONT_DIRS) { const p = join(d, file); if (existsSync(p)) return new Uint8Array(readFileSync(p)); }
  throw new Error("police introuvable : " + file);
}
export function readWasm() {
  // Rien n'importe ce fichier : il est livré grâce à includeFiles (vercel.json).
  const tries = [];
  try { tries.push(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")); } catch (e) { /* suite */ }
  tries.push(join(process.cwd(), "node_modules", "@resvg", "resvg-wasm", "index_bg.wasm"));
  for (const p of tries) if (p && existsSync(p)) return readFileSync(p);
  throw new Error("moteur de rendu introuvable (essayé : " + tries.join(", ") + ")");
}
