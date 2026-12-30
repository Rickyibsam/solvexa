import { readdirSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import path from "node:path";

const publicDir = path.resolve("public");
const htmlFiles = readdirSync(publicDir).filter((name) => name.endsWith(".html"));
let checked = 0;
for (const file of htmlFiles) {
  const html = readFileSync(path.join(publicDir, file), "utf8");
  const scripts = html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi);
  for (const match of scripts) {
    new Script(match[1], { filename: file });
    checked += 1;
  }
}
console.log("Validated " + checked + " inline scripts across " + htmlFiles.length + " HTML pages.");
