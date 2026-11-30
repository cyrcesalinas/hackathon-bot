import 'dotenv/config';
import { access, readFile, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import oracledb from 'oracledb';

const requiredVariables = [
  'ADB_USER',
  'ADB_PASSWORD',
  'ADB_CONNECT_STRING',
  'ADB_WALLET_DIR',
  'ADB_WALLET_PASSWORD',
];
// Lab 3 runs this before memory:setup creates the personal-note tables.
const requiredTables = ['AGENT_PROFILES'];
const useColor = Boolean(process.stdout.isTTY && !process.env.NO_COLOR);
let failed = false;

function paint(text, colorCode) {
  return useColor ? `\u001b[${colorCode}m${text}\u001b[0m` : text;
}

function report(label, ok, detail = '') {
  const status = ok ? paint('PASS', 32) : paint('FAIL', 31);
  console.log(`${status} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) failed = true;
}

function safeErrorCode(error) {
  return error?.code || error?.name || 'UNKNOWN_ERROR';
}

async function checkPrivateFile(path, label) {
  try {
    const info = await stat(path);
    const isFile = info.isFile();
    const ownerCanRead = Boolean(info.mode & 0o400);
    const privateMode = (info.mode & 0o077) === 0;
    report(label, isFile && ownerCanRead && privateMode,
      isFile && ownerCanRead && privateMode ? 'present and owner-only' : 'missing, unreadable, or accessible by group/others');
    return isFile && ownerCanRead && privateMode;
  } catch {
    report(label, false, 'missing or unreadable');
    return false;
  }
}

async function main() {
  const envPath = join(process.cwd(), '.env');
  let envPrivate = false;
  try {
    const info = await stat(envPath);
    envPrivate = info.isFile() && Boolean(info.mode & 0o400) && (info.mode & 0o077) === 0;
    report('.env permissions', envPrivate,
      envPrivate ? 'owner-only' : 'set permissions with chmod 600 .env');
  } catch {
    report('.env permissions', false, 'file not found; create .env before continuing');
  }

  const missing = requiredVariables.filter((name) => !process.env[name]?.trim());
  report('required ADB settings', missing.length === 0,
    missing.length === 0 ? 'all present' : `missing ${missing.join(', ')}`);
  if (!envPrivate || missing.length) return;

  const walletDir = process.env.ADB_WALLET_DIR.trim();
  let walletDirectoryReady = false;
  try {
    const info = await stat(walletDir);
    walletDirectoryReady = info.isDirectory() && (info.mode & 0o077) === 0;
    report('wallet directory permissions', walletDirectoryReady,
      walletDirectoryReady ? 'directory is owner-only' : 'directory missing or accessible by group/others');
  } catch {
    report('wallet directory permissions', false, 'directory missing or unreadable');
  }

  const tnsPath = join(walletDir, 'tnsnames.ora');
  const pemPath = join(walletDir, 'ewallet.pem');
  const tnsPrivate = await checkPrivateFile(tnsPath, 'wallet tnsnames.ora');
  const pemPrivate = await checkPrivateFile(pemPath, 'wallet ewallet.pem');
  if (!walletDirectoryReady || !tnsPrivate || !pemPrivate) return;

  let aliasFound = false;
  try {
    await access(tnsPath, constants.R_OK);
    const tns = await readFile(tnsPath, 'utf8');
    const aliases = tns.split(/\r?\n/)
      .map((line) => line.match(/^\s*([A-Za-z0-9_.-]+(?:\s*,\s*[A-Za-z0-9_.-]+)*)\s*=/)?.[1])
      .filter(Boolean)
      .flatMap((line) => line.split(',').map((alias) => alias.trim().toLowerCase()));
    aliasFound = aliases.includes(process.env.ADB_CONNECT_STRING.trim().toLowerCase());
  } catch {
    aliasFound = false;
  }
  report('TNS alias', aliasFound,
    aliasFound ? 'configured alias exists in wallet' : 'configured alias was not found in wallet/tnsnames.ora');
  if (!aliasFound) return;

  let connection;
  try {
    connection = await oracledb.getConnection({
      user: process.env.ADB_USER.trim(),
      password: process.env.ADB_PASSWORD,
      connectString: process.env.ADB_CONNECT_STRING.trim(),
      configDir: walletDir,
      walletLocation: walletDir,
      walletPassword: process.env.ADB_WALLET_PASSWORD,
    });
    connection.callTimeout = 10_000;
    await connection.execute('SELECT 1 FROM DUAL');
    report('ADB wallet-backed connection', true, 'connected and SELECT 1 FROM DUAL succeeded');

    const result = await connection.execute(
      `SELECT TABLE_NAME FROM USER_TABLES WHERE TABLE_NAME IN (${requiredTables.map((_, i) => `:${i + 1}`).join(', ')})`,
      requiredTables,
    );
    const found = new Set(result.rows.map((row) => row[0]));
    const missingTables = requiredTables.filter((table) => !found.has(table));
    report('agent storage table', missingTables.length === 0,
      missingTables.length === 0 ? 'all required tables are accessible in the connected schema' : `missing ${missingTables.join(', ')}`);
  } catch (error) {
    report('ADB wallet-backed connection', false, safeErrorCode(error));
  } finally {
    if (connection) await connection.close().catch(() => {});
  }
}

try {
  await main();
} catch (error) {
  report('preflight', false, safeErrorCode(error));
}

if (failed) {
  console.error(paint('Setup check failed.', 31), 'Review the indicated settings and rerun npm run setup:check.');
  process.exitCode = 1;
} else {
  console.log(paint('Setup check passed.', 32), paint('✓', 32));
}
