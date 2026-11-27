import 'dotenv/config';
import oracledb from 'oracledb';

const LIVELABS_POOL_ALIAS = 'discord-bot-livelabs';
let poolPromise;

export function resolveLiveLabsDbConfig(env = process.env) {
  const walletDir = env.ADB_WALLET_DIR?.trim() || '';
  return {
    user: env.LIVELABS_DB_USER?.trim() || env.ADB_USER?.trim() || '',
    password: env.LIVELABS_DB_PASSWORD || env.ADB_PASSWORD || '',
    connectString: env.ADB_CONNECT_STRING?.trim() || '',
    configDir: walletDir,
    walletLocation: walletDir,
    walletPassword: env.ADB_WALLET_PASSWORD || '',
  };
}

export function isLiveLabsDbConfigured(env = process.env) {
  const config = resolveLiveLabsDbConfig(env);
  return Boolean(
    config.user &&
    config.password &&
    config.connectString &&
    config.configDir &&
    config.walletPassword,
  );
}

export async function getLiveLabsPool(env = process.env) {
  if (!isLiveLabsDbConfigured(env)) throw new Error('LIVELABS_DB_NOT_CONFIGURED');
  if (!poolPromise) {
    poolPromise = oracledb.createPool({
      ...resolveLiveLabsDbConfig(env),
      poolAlias: LIVELABS_POOL_ALIAS,
      poolMin: 0,
      poolMax: 4,
      poolIncrement: 1,
    }).catch((error) => {
      poolPromise = undefined;
      throw error;
    });
  }
  return poolPromise;
}

export async function checkLiveLabsDbConnection(env = process.env) {
  const pool = await getLiveLabsPool(env);
  const connection = await pool.getConnection();
  try {
    connection.callTimeout = 10_000;
    await connection.execute('SELECT 1 FROM DUAL');
  } finally {
    await connection.close();
  }
}

export async function closeLiveLabsPool() {
  if (!poolPromise) return;
  const pool = await poolPromise;
  poolPromise = undefined;
  await pool.close(10);
}
