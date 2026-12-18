import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const filter = process.argv.slice(2);

function tests(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true })
    .map(String)
    .filter((file) => /\.test\.tsx?$/.test(file))
    .map((file) => join(folder, file))
    .filter((file) => filter.length === 0 || filter.some((part) => file.includes(part)));
}

async function bundle(files, out) {
  const vite = createRequire(join(root, "packages/ui/package.json")).resolve("vite");
  const { build } = await import(pathToFileURL(createRequire(vite).resolve("rolldown")).href);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const outputs = [];
  for (const file of files) {
    const name = file.slice(file.lastIndexOf("/") + 1).replace(/\.tsx?$/, ".mjs");
    await build({
      input: file,
      platform: "node",
      external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("\0"),
      transform: { jsx: "react-jsx", define: { "import.meta.hot": "undefined" } },
      output: { file: join(out, name), format: "esm" },
      logLevel: "silent",
    });
    outputs.push(join(out, name));
  }
  return outputs;
}

const direct = [...tests(join(root, "packages/protocol/test")), ...tests(join(root, "packages/backend/test"))];
const ui = tests(join(root, "packages/ui/test"));
const bundled = ui.length ? await bundle(ui, join(root, "packages/ui/.test-out")) : [];
const files = [...direct, ...bundled];
if (files.length === 0) {
  console.log("No tests found");
  process.exit(0);
}
const result = spawnSync(process.execPath, ["--test", "--test-reporter=spec", ...files], { stdio: "inherit", cwd: root });
process.exit(result.status ?? 1);
