import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import oracledb from 'oracledb';
import { getLiveLabsPool, closeLiveLabsPool } from '../livelabs/database.js';

const expected = {
  LIVELABS_IMPORT_RUNS: [
    'IMPORT_ID', 'SOURCE_FILE', 'SOURCE_SHA256', 'SOURCE_ROW_COUNT',
    'IMPORTED_ROW_COUNT', 'INSERTED_ROW_COUNT', 'UPDATED_ROW_COUNT',
    'DEACTIVATED_ROW_COUNT', 'STATUS', 'ERROR_MESSAGE', 'STARTED_AT', 'FINISHED_AT',
  ],
  LIVELABS_WORKSHOPS: [
    'WORKSHOP_ID', 'TITLE', 'DESCRIPTION', 'WORKSHOP_URL', 'SEARCH_TEXT', 'EMBEDDING',
    'EMBEDDING_MODEL', 'EMBEDDING_STATUS', 'EMBEDDING_ERROR', 'ACTIVE',
    'SOURCE_ROW_NO', 'SOURCE_FILE', 'LAST_IMPORT_ID', 'CREATED_AT', 'UPDATED_AT',
  ],
};

let connection;
try {
  const pool = await getLiveLabsPool();
  connection = await pool.getConnection();
  connection.callTimeout = 30000;
  const source = await readFile(new URL('../db/livelabs-schema.sql', import.meta.url), 'utf8');
  for (const statement of source.split(/^\/\s*$/m).map((part) => part.trim()).filter(Boolean)) {
    await connection.execute(statement);
  }
  const result = await connection.execute(
    `SELECT TABLE_NAME, COLUMN_NAME FROM USER_TAB_COLUMNS
      WHERE TABLE_NAME IN ('LIVELABS_IMPORT_RUNS', 'LIVELABS_WORKSHOPS')`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  for (const [table, columns] of Object.entries(expected)) {
    const actual = new Set(result.rows.filter((row) => row.TABLE_NAME === table).map((row) => row.COLUMN_NAME));
    const missing = columns.filter((column) => !actual.has(column));
    if (missing.length) throw new Error(`LIVELABS_SCHEMA_INCOMPATIBLE:${table}:${missing.join(',')}`);
  }
  console.log('LiveLabs import and workshop tables are installed.');
} catch (error) {
  console.error('LiveLabs setup failed:', error.code || error.message || error.name);
  process.exitCode = 1;
} finally {
  if (connection) await connection.close();
  await closeLiveLabsPool();
}
