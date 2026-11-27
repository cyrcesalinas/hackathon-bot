import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isLiveLabsDbConfigured } from '../livelabs/database.js';

const ifConfigured = process.argv.includes('--if-configured');
if (!isLiveLabsDbConfigured()) {
  if (ifConfigured) {
    console.log('LiveLabs setup skipped because the database connection is not configured.');
    process.exit(0);
  }
  console.error('LiveLabs installation requires the documented ADB settings.');
  process.exit(1);
}

const steps = [
  ['setup-livelabs-model.js'],
  ['setup-livelabs.js'],
  ['import-livelabs.js'],
  ['embed-livelabs.js', '--retry-failed'],
  ['check-livelabs.js'],
  ['test-livelabs.js', 'I want to learn Oracle AI Vector Search'],
];

for (const args of steps) {
  const script = fileURLToPath(new URL(args[0], import.meta.url));
  const result = spawnSync(process.execPath, [script, ...args.slice(1)], {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

console.log('LiveLabs semantic search installation and verification completed.');
