// Builds the folder that goes onto a PHP server: examples/php + the built library in lib/.
//   npm run package:php   →   deploy/allinone3d-php/  and  deploy/allinone3d-php.zip
// Run `npm run build` first (the npm script does).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "three/addons/libs/fflate.module.js";

const out = "deploy/allinone3d-php";
if (!existsSync("dist/allinone3d.js")) {
  console.error("dist/allinone3d.js is missing: run `npm run build` first");
  process.exit(1);
}
rmSync("deploy", { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// PHP pages, endpoints, schemas, server settings; never local credentials, databases or uploads
const skip = /^(config\.local\.php|.*\.sqlite|\.gitignore)$/;
for (const name of readdirSync("examples/php")) {
  const from = join("examples/php", name);
  if (skip.test(name) || statSync(from).isDirectory()) continue;
  cpSync(from, join(out, name));
}
mkdirSync(join(out, "uploads/models"), { recursive: true });
cpSync("examples/php/uploads/.htaccess", join(out, "uploads/.htaccess"));

// the ES module build: entry + lazily loaded chunks (no source maps, no classic-script build)
mkdirSync(join(out, "lib/chunks"), { recursive: true });
cpSync("dist/allinone3d.js", join(out, "lib/allinone3d.js"));
for (const name of readdirSync("dist/chunks"))
  if (name.endsWith(".js")) cpSync(join("dist/chunks", name), join(out, "lib/chunks", name));

// zip with the same layout (folder name inside the archive)
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files[relative("deploy", p).replace(/\\/g, "/")] = readFileSync(p);
  }
};
walk(out);
files["allinone3d-php/uploads/models/"] = new Uint8Array(); // keep the empty folder
writeFileSync("deploy/allinone3d-php.zip", zipSync(files, { level: 9 }));

const size = (n) => `${(n / 1024).toFixed(0)} KB`;
const total = Object.values(files).reduce((n, b) => n + b.length, 0);
console.log(
  `${out}/ (${Object.keys(files).length} files, ${size(total)}) and deploy/allinone3d-php.zip (${size(statSync("deploy/allinone3d-php.zip").size)})`,
);
