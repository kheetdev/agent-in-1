// Stamps the API origin into the built sign-in page.
//
// The origin is declared once, in src/api/nadwa/config.ts. login.html carries the
// __NADWA_API_ORIGIN__ placeholder, and this script fills it from that one declaration while
// the page is copied into dist, so changing the origin never means editing two files.
//
// Usage: node scripts/stamp-api-origin.mjs   (after `vite build` and after login.html is
// copied to dist/login/index.html, and signup.html to dist/signup/index.html)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const PLACEHOLDER = '__NADWA_API_ORIGIN__';
const configPath = 'src/api/nadwa/config.ts';
const targets = ['dist/login/index.html', 'dist/signup/index.html', 'dist/join/index.html', 'dist/404.html'];

const config = readFileSync(configPath, 'utf8');
const match = config.match(/NADWA_API_ORIGIN\s*=\s*['"]([^'"]+)['"]/);
if (!match) {
  console.error(`stamp-api-origin: no NADWA_API_ORIGIN found in ${configPath}`);
  process.exit(1);
}
const origin = match[1];

for (const targetPath of targets) {
  if (!existsSync(targetPath)) {
    console.error(`stamp-api-origin: ${targetPath} is missing — copy the pages there first`);
    process.exit(1);
  }

  const html = readFileSync(targetPath, 'utf8');
  const stamped = html.split(PLACEHOLDER).join(origin);
  writeFileSync(targetPath, stamped);

  if (stamped.includes(PLACEHOLDER)) {
    console.error(`stamp-api-origin: placeholder still present in ${targetPath}`);
    process.exit(1);
  }

  console.log(`stamp-api-origin: ${origin} -> ${targetPath}`);
}
