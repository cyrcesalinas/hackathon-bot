import 'dotenv/config';
import oracledb from 'oracledb';
import { getLiveLabsPool, closeLiveLabsPool } from '../livelabs/database.js';

let connection;
try {
  const pool = await getLiveLabsPool();
  connection = await pool.getConnection();
  connection.callTimeout = 30000;
  const tables = await connection.execute(
    `SELECT TABLE_NAME FROM USER_TABLES
      WHERE TABLE_NAME IN ('LIVELABS_IMPORT_RUNS', 'LIVELABS_WORKSHOPS')
      ORDER BY TABLE_NAME`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  if (tables.rows.length !== 2) throw new Error('LIVELABS_TABLES_MISSING');
  const counts = await connection.execute(
    `SELECT COUNT(*) AS TOTAL,
            SUM(CASE WHEN ACTIVE = 'Y' THEN 1 ELSE 0 END) AS ACTIVE,
            SUM(CASE WHEN ACTIVE = 'Y' AND EMBEDDING_STATUS = 'pending' THEN 1 ELSE 0 END) AS PENDING,
            SUM(CASE WHEN ACTIVE = 'Y' AND EMBEDDING_STATUS = 'ready' THEN 1 ELSE 0 END) AS READY,
            SUM(CASE WHEN ACTIVE = 'Y' AND EMBEDDING_STATUS = 'failed' THEN 1 ELSE 0 END) AS FAILED,
            SUM(CASE WHEN ACTIVE = 'Y' AND EMBEDDING IS NOT NULL THEN 1 ELSE 0 END) AS WITH_VECTOR,
            SUM(CASE WHEN ACTIVE = 'Y' AND WORKSHOP_URL IS NULL THEN 1 ELSE 0 END) AS MISSING_URL
       FROM LIVELABS_WORKSHOPS`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  const latest = await connection.execute(
    `SELECT IMPORT_ID, SOURCE_FILE, SOURCE_ROW_COUNT, IMPORTED_ROW_COUNT,
            INSERTED_ROW_COUNT, UPDATED_ROW_COUNT, DEACTIVATED_ROW_COUNT,
            STATUS, STARTED_AT, FINISHED_AT
       FROM LIVELABS_IMPORT_RUNS
      ORDER BY STARTED_AT DESC FETCH FIRST 1 ROW ONLY`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  console.log(JSON.stringify({ catalog: counts.rows[0], latestImport: latest.rows[0] || null }, null, 2));
  if (!counts.rows[0].ACTIVE) throw new Error('LIVELABS_NO_ACTIVE_WORKSHOPS');
  if (counts.rows[0].MISSING_URL) throw new Error('LIVELABS_WORKSHOP_URLS_MISSING');
  if (counts.rows[0].PENDING || counts.rows[0].FAILED ||
      counts.rows[0].READY !== counts.rows[0].ACTIVE ||
      counts.rows[0].WITH_VECTOR !== counts.rows[0].ACTIVE) {
    throw new Error('LIVELABS_EMBEDDINGS_INCOMPLETE');
  }
} catch (error) {
  console.error('LiveLabs check failed:', error.code || error.message || error.name);
  process.exitCode = 1;
} finally {
  if (connection) await connection.close();
  await closeLiveLabsPool();
}
