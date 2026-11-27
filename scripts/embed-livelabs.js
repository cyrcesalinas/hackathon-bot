import 'dotenv/config';
import oracledb from 'oracledb';
import { getLiveLabsPool, closeLiveLabsPool } from '../livelabs/database.js';
import { embedLiveLabsText, getLiveLabsEmbeddingConfig } from '../livelabs/embeddings.js';

function parsePositiveInteger(value, fallback, name) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name}_INVALID`);
  return parsed;
}

const retryFailed = process.argv.includes('--retry-failed');
const commitEvery = parsePositiveInteger(process.env.LIVELABS_EMBEDDING_COMMIT_EVERY, 20, 'LIVELABS_EMBEDDING_COMMIT_EVERY');
const maxConsecutiveFailures = parsePositiveInteger(
  process.env.LIVELABS_EMBEDDING_MAX_CONSECUTIVE_FAILURES,
  5,
  'LIVELABS_EMBEDDING_MAX_CONSECUTIVE_FAILURES',
);
const configuredLimit = process.env.LIVELABS_EMBEDDING_LIMIT?.trim();
const limit = configuredLimit ? parsePositiveInteger(configuredLimit, undefined, 'LIVELABS_EMBEDDING_LIMIT') : undefined;
const config = getLiveLabsEmbeddingConfig();

let connection;
let completed = 0;
let failed = 0;
let consecutiveFailures = 0;
try {
  const pool = await getLiveLabsPool();
  connection = await pool.getConnection();
  connection.callTimeout = 90000;
  const result = await connection.execute(
    `SELECT WORKSHOP_ID, DBMS_LOB.SUBSTR(SEARCH_TEXT, 4000, 1) AS SEARCH_TEXT
       FROM LIVELABS_WORKSHOPS
      WHERE ACTIVE = 'Y'
        AND (
          EMBEDDING_STATUS = 'pending'
          OR (EMBEDDING_STATUS = 'ready' AND (EMBEDDING IS NULL OR NVL(EMBEDDING_MODEL, ' ') <> :modelId))
          OR (:retryFailed = 1 AND EMBEDDING_STATUS = 'failed')
        )
      ORDER BY SOURCE_ROW_NO, WORKSHOP_ID`,
    { modelId: config.modelId, retryFailed: retryFailed ? 1 : 0 },
    { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 100000 },
  );
  const rows = limit ? result.rows.slice(0, limit) : result.rows;

  for (const row of rows) {
    try {
      const embedding = await embedLiveLabsText(connection, row.SEARCH_TEXT, config);
      await connection.execute(
        `UPDATE LIVELABS_WORKSHOPS
            SET EMBEDDING = :embedding,
                EMBEDDING_MODEL = :modelId,
                EMBEDDING_STATUS = 'ready',
                EMBEDDING_ERROR = NULL,
                UPDATED_AT = SYSTIMESTAMP
          WHERE WORKSHOP_ID = :workshopId`,
        {
          embedding: { type: oracledb.DB_TYPE_VECTOR, val: embedding },
          modelId: config.modelId,
          workshopId: row.WORKSHOP_ID,
        },
      );
      completed++;
      consecutiveFailures = 0;
    } catch (error) {
      failed++;
      consecutiveFailures++;
      const errorCode = String(error.code || error.name || 'LIVELABS_EMBEDDING_FAILED').slice(0, 1000);
      await connection.execute(
        `UPDATE LIVELABS_WORKSHOPS
            SET EMBEDDING = NULL,
                EMBEDDING_MODEL = :modelId,
                EMBEDDING_STATUS = 'failed',
                EMBEDDING_ERROR = :errorCode,
                UPDATED_AT = SYSTIMESTAMP
          WHERE WORKSHOP_ID = :workshopId`,
        { modelId: config.modelId, errorCode, workshopId: row.WORKSHOP_ID },
      );
    }

    if ((completed + failed) % commitEvery === 0) {
      await connection.commit();
      console.log(`LiveLabs embedding progress: ${completed + failed}/${rows.length}.`);
    }
    if (consecutiveFailures >= maxConsecutiveFailures) {
      await connection.commit();
      throw new Error('LIVELABS_EMBEDDING_FAILURE_LIMIT');
    }
  }
  await connection.commit();
  console.log(`LiveLabs embedding completed with ${completed} ready and ${failed} failed using ${config.modelId}.`);
  if (failed) process.exitCode = 1;
} catch (error) {
  if (connection) await connection.rollback().catch(() => {});
  console.error('LiveLabs embedding failed:', error.code || error.message || error.name);
  process.exitCode = 1;
} finally {
  if (connection) await connection.close();
  await closeLiveLabsPool();
}
