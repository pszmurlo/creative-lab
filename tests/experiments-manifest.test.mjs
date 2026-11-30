import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

test('experiments.json has valid entries and matching files', () => {
  const manifest = JSON.parse(fs.readFileSync('experiments.json', 'utf8'));
  assert.ok(Array.isArray(manifest));
  assert.ok(manifest.length >= 24);
  const seen = new Set();
  for (const e of manifest) {
    assert.ok(e.slug); assert.ok(e.title); assert.ok(e.href); assert.ok(e.thumb);
    assert.ok(!seen.has(e.slug), 'duplicate '+e.slug);
    seen.add(e.slug);
    assert.ok(fs.existsSync(e.href), e.href);
    assert.ok(fs.existsSync(e.thumb), e.thumb);
  }
});

test('generator check passes', () => {
  const out = execFileSync('node', ['scripts/generate-experiments.mjs', '--check'], {encoding:'utf8'});
  assert.match(out, /up to date/);
});
