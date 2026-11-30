#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const manifestPath = path.join(root, 'experiments.json');
const write = process.argv.includes('--write');
const check = process.argv.includes('--check');

function fail(msg) { console.error(msg); process.exitCode = 1; }
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

if (!fs.existsSync(manifestPath)) { console.error('Missing experiments.json'); process.exit(1); }
const manifest = readJson(manifestPath);
if (!Array.isArray(manifest)) fail('experiments.json must be an array');

const seen = new Set();
for (const [i, e] of manifest.entries()) {
  for (const k of ['slug','no','title','description','tag','href','thumb']) {
    if (!(k in e)) fail(`Entry ${i} missing ${k}`);
  }
  if (seen.has(e.slug)) fail(`Duplicate slug: ${e.slug}`);
  seen.add(e.slug);
  for (const p of [e.href, e.thumb]) {
    if (typeof p === 'string' && !p.startsWith('http') && !fs.existsSync(path.join(root, p))) {
      fail(`Missing path for ${e.slug}: ${p}`);
    }
  }
}

function esc(s='') { return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
const items = manifest.map(e => `    <li><a href="${esc(e.href)}">
      <span class="no">${String(e.no).padStart(2,'0')}</span>
      <img class="thumb" src="${esc(e.thumb)}" width="256" height="160" alt="" loading="lazy" decoding="async">
      <span><span class="name">${esc(e.title)}</span><span class="desc">${esc(e.description)}</span></span>
      <span class="tag">${esc(e.tag)}</span></a></li>`).join('\n');

if (write || check) {
  const indexPath = path.join(root, 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');
  const start = html.indexOf('  <ol>');
  const end = html.indexOf('  </ol>');
  if (start < 0 || end < 0 || end < start) fail('Could not locate <ol> in index.html');
  const next = html.slice(0, start + 6) + '\n' + items + '\n' + html.slice(end);
  if (check && next !== html) fail('index.html is out of date. Run: node scripts/generate-experiments.mjs --write');
  if (write && next !== html) fs.writeFileSync(indexPath, next);
  console.log(next === html ? 'index.html up to date' : (write ? 'index.html updated' : 'index.html would change'));
} else {
  console.log(`Validated ${manifest.length} experiments`);
}
