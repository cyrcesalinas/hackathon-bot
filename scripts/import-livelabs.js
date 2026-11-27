import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import oracledb from 'oracledb';
import { getLiveLabsPool, closeLiveLabsPool } from '../livelabs/database.js';
import { parseCsv } from '../livelabs/csv.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const inputPath = resolve(process.argv[2] || 'data/livelabs/workshops.csv');
const sourceFile = basename(inputPath);
const raw = await readFile(inputPath, 'utf8');
const sourceSha256 = sha256(raw);
const parsed = parseCsv(raw.replace(/^\uFEFF/, ''));

if (
  parsed.length < 2 ||
  parsed[0].length !== 3 ||
  parsed[0][0] !== 'Title' ||
  parsed[0][1] !== 'Description' ||
  parsed[0][2] !== 'URL'
) {
  throw new Error('LIVELABS_CSV_HEADERS_REQUIRED:Title,Description,URL');
}

const unique = new Map();
for (let index = 1; index < parsed.length; index++) {
  const [rawTitle = '', rawDescription = '', rawUrl = '', ...extra] = parsed[index];
  if (extra.length) throw new Error(`LIVELABS_CSV_COLUMN_COUNT:${index + 1}`);
  const title = rawTitle.trim();
  const description = rawDescription.trim();
  if (!title) continue;
  let workshopUrl;
  try {
    workshopUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error(`LIVELABS_CSV_URL_INVALID:${index + 1}`);
  }
  if (workshopUrl.protocol !== 'https:' || workshopUrl.hostname !== 'livelabs.oracle.com') {
    throw new Error(`LIVELABS_CSV_URL_INVALID:${index + 1}`);
  }
  const searchText = `Title: ${title}\nDescription: ${description}`;
  const id = sha256(`${title}\u0000${description}`);
  if (!unique.has(id)) unique.set(id, {
    id,
    title,
    description,
    workshopUrl: workshopUrl.href,
    searchText,
    sourceRow: index + 1,
    sourceFile,
  });
}

if (!unique.size) throw new Error('LIVELABS_CSV_NO_DATA');

const runId = randomUUID();
let connection;
let runRecorded = false;
try {
  const pool = await getLiveLabsPool();
  connection = await pool.getConnection();
  connection.callTimeout = 120000;
  await connection.execute(
    `INSERT INTO LIVELABS_IMPORT_RUNS (
       IMPORT_ID, SOURCE_FILE, SOURCE_SHA256, SOURCE_ROW_COUNT, STATUS
     ) VALUES (:runId, :sourceFile, :sourceSha256, :sourceRows, 'running')`,
    { runId, sourceFile, sourceSha256, sourceRows: parsed.length - 1 },
  );
  await connection.commit();
  runRecorded = true;

  const existingResult = await connection.execute(
    'SELECT WORKSHOP_ID FROM LIVELABS_WORKSHOPS',
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  const existing = new Set(existingResult.rows.map((row) => row.WORKSHOP_ID));
  const rows = [...unique.values()].map((row) => ({ ...row, runId }));
  await connection.executeMany(
    `MERGE INTO LIVELABS_WORKSHOPS target
     USING (
       SELECT :id AS WORKSHOP_ID, :title AS TITLE, :description AS DESCRIPTION,
              :workshopUrl AS WORKSHOP_URL, :searchText AS SEARCH_TEXT,
              :sourceRow AS SOURCE_ROW_NO,
              :sourceFile AS SOURCE_FILE, :runId AS LAST_IMPORT_ID
         FROM DUAL
     ) source
     ON (target.WORKSHOP_ID = source.WORKSHOP_ID)
     WHEN MATCHED THEN UPDATE SET
       target.TITLE = source.TITLE,
       target.DESCRIPTION = source.DESCRIPTION,
       target.WORKSHOP_URL = source.WORKSHOP_URL,
       target.SEARCH_TEXT = source.SEARCH_TEXT,
       target.ACTIVE = 'Y',
       target.SOURCE_ROW_NO = source.SOURCE_ROW_NO,
       target.SOURCE_FILE = source.SOURCE_FILE,
       target.LAST_IMPORT_ID = source.LAST_IMPORT_ID,
       target.UPDATED_AT = SYSTIMESTAMP
     WHEN NOT MATCHED THEN INSERT (
       WORKSHOP_ID, TITLE, DESCRIPTION, WORKSHOP_URL, SEARCH_TEXT, EMBEDDING_STATUS, ACTIVE,
       SOURCE_ROW_NO, SOURCE_FILE, LAST_IMPORT_ID
     ) VALUES (
       source.WORKSHOP_ID, source.TITLE, source.DESCRIPTION, source.WORKSHOP_URL, source.SEARCH_TEXT,
       'pending', 'Y', source.SOURCE_ROW_NO, source.SOURCE_FILE, source.LAST_IMPORT_ID
     )`,
    rows,
    {
      bindDefs: {
        id: { type: oracledb.STRING, maxSize: 64 },
        title: { type: oracledb.STRING, maxSize: 4000 },
        description: { type: oracledb.STRING, maxSize: 32767 },
        workshopUrl: { type: oracledb.STRING, maxSize: 2000 },
        searchText: { type: oracledb.STRING, maxSize: 32767 },
        sourceRow: { type: oracledb.NUMBER },
        sourceFile: { type: oracledb.STRING, maxSize: 512 },
        runId: { type: oracledb.STRING, maxSize: 36 },
      },
    },
  );
  const deactivated = await connection.execute(
    `UPDATE LIVELABS_WORKSHOPS
        SET ACTIVE = 'N', UPDATED_AT = SYSTIMESTAMP
      WHERE ACTIVE = 'Y' AND LAST_IMPORT_ID <> :runId`,
    { runId },
  );
  const inserted = rows.filter((row) => !existing.has(row.id)).length;
  const updated = rows.length - inserted;
  await connection.execute(
    `UPDATE LIVELABS_IMPORT_RUNS
        SET IMPORTED_ROW_COUNT = :imported,
            INSERTED_ROW_COUNT = :inserted,
            UPDATED_ROW_COUNT = :updated,
            DEACTIVATED_ROW_COUNT = :deactivated,
            STATUS = 'completed',
            FINISHED_AT = SYSTIMESTAMP
      WHERE IMPORT_ID = :runId`,
    { imported: rows.length, inserted, updated, deactivated: deactivated.rowsAffected, runId },
  );
  await connection.commit();
  console.log(`LiveLabs import completed: ${rows.length} active, ${inserted} inserted, ${updated} refreshed, ${deactivated.rowsAffected} deactivated.`);
  console.log('New workshops are marked pending until embeddings are generated.');
} catch (error) {
  if (connection) {
    await connection.rollback().catch(() => {});
    if (runRecorded) {
      await connection.execute(
        `UPDATE LIVELABS_IMPORT_RUNS
            SET STATUS = 'failed', ERROR_MESSAGE = :message, FINISHED_AT = SYSTIMESTAMP
          WHERE IMPORT_ID = :runId`,
        { message: String(error.code || error.message || error.name).slice(0, 1000), runId },
      ).then(() => connection.commit()).catch(() => {});
    }
  }
  console.error('LiveLabs import failed:', error.code || error.message || error.name);
  process.exitCode = 1;
} finally {
  if (connection) await connection.close();
  await closeLiveLabsPool();
}
