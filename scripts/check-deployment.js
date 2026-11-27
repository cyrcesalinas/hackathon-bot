import 'dotenv/config';
import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { checkAdbConnection, closeAdbPool, isAdbConfigured } from '../db/connection.js';
import { closeAgentStorePool, isAgentStoreConfigured, listGlobalAgents } from '../db/agent-store.js';
import {
  checkLiveLabsDbConnection,
  closeLiveLabsPool,
  isLiveLabsDbConfigured,
  resolveLiveLabsDbConfig,
} from '../livelabs/database.js';

const requiredCore = ['APP_ID', 'DISCORD_TOKEN', 'PUBLIC_KEY', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'];
const missingCore = requiredCore.filter((name) => !process.env[name]?.trim());
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor !== 24) throw new Error(`NODE_VERSION_UNSUPPORTED:${process.versions.node}`);
if (missingCore.length) throw new Error(`ENV_REQUIRED:${missingCore.join(',')}`);

const envPath = resolve('.env');
await access(envPath, constants.R_OK);
if (process.platform !== 'win32') {
  const mode = (await stat(envPath)).mode & 0o777;
  if (mode & 0o077) throw new Error(`ENV_PERMISSIONS_TOO_OPEN:${mode.toString(8)}`);
}

const adbNames = ['ADB_USER', 'ADB_PASSWORD', 'ADB_CONNECT_STRING', 'ADB_WALLET_DIR', 'ADB_WALLET_PASSWORD'];
const adbValues = adbNames.filter((name) => process.env[name]?.trim());
if (adbValues.length && adbValues.length !== adbNames.length) {
  throw new Error(`ADB_CONFIG_PARTIAL:${adbNames.filter((name) => !process.env[name]?.trim()).join(',')}`);
}

try {
  if (isAdbConfigured()) {
    const walletDir = process.env.ADB_WALLET_DIR.trim();
    await access(resolve(walletDir, 'tnsnames.ora'), constants.R_OK);
    await access(resolve(walletDir, 'ewallet.pem'), constants.R_OK);
    await checkAdbConnection();
    console.log('ADB connection verified.');

    if (!isAgentStoreConfigured()) throw new Error('AGENT_STORE_NOT_CONFIGURED');
    await listGlobalAgents();
    console.log('Agent profile store verified.');

    if (!isLiveLabsDbConfigured()) throw new Error('LIVELABS_DB_NOT_CONFIGURED');
    await checkLiveLabsDbConnection();
    console.log(`LiveLabs database connection verified for ${resolveLiveLabsDbConfig().user}.`);
  } else {
    console.log('ADB is not configured; database, agent-store, memory, and LiveLabs features will be unavailable.');
  }

  console.log('Deployment preflight completed without exposing credential values.');
} finally {
  await Promise.allSettled([
    closeAgentStorePool(),
    closeLiveLabsPool(),
    closeAdbPool(),
  ]);
}
