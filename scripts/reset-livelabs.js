import 'dotenv/config';
import oracledb from 'oracledb';
import { getLiveLabsPool, closeLiveLabsPool } from '../livelabs/database.js';
import { getLiveLabsEmbeddingConfig } from '../livelabs/embeddings.js';

const CONFIRM_FLAG = '--confirm-reset';
const TABLES = ['LIVELABS_WORKSHOPS', 'LIVELABS_IMPORT_RUNS'];
const confirmed = process.argv.includes(CONFIRM_FLAG);

async function tableRowCount(connection, tableName) {
  const result = await connection.execute(
    `SELECT COUNT(*) AS ROW_COUNT FROM ${tableName}`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  return Number(result.rows?.[0]?.ROW_COUNT ?? 0);
}

let connection;
try {
  const pool = await getLiveLabsPool();
  connection = await pool.getConnection();
  connection.callTimeout = 30000;

  const tableResult = await connection.execute(
    `SELECT TABLE_NAME
       FROM USER_TABLES
      WHERE TABLE_NAME IN ('LIVELABS_WORKSHOPS', 'LIVELABS_IMPORT_RUNS')
      ORDER BY TABLE_NAME`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  const existingTables = new Set(tableResult.rows.map((row) => row.TABLE_NAME));
  const counts = {};
  for (const tableName of TABLES) {
    counts[tableName] = existingTables.has(tableName)
      ? await tableRowCount(connection, tableName)
      : null;
  }

  const config = getLiveLabsEmbeddingConfig();
  const modelName = config.provider === 'database' ? config.model.toUpperCase() : null;
  let modelExists = false;
  if (modelName) {
    const modelResult = await connection.execute(
      'SELECT MODEL_NAME FROM USER_MINING_MODELS WHERE MODEL_NAME = :modelName',
      { modelName },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
    modelExists = modelResult.rows.length > 0;
  }

  console.log('LiveLabs reset scope:');
  for (const tableName of TABLES) {
    const count = counts[tableName];
    console.log(`- ${tableName}: ${count === null ? 'not installed' : `${count} rows`}`);
  }
  console.log(`- Embedding model: ${modelName ? `${modelName} (${modelExists ? 'installed' : 'not installed'})` : 'remote provider; no database model'}`);
  console.log('- Packaged CSV: preserved');

  if (!confirmed) {
    console.log('\nNo changes were made. To erase this LiveLabs scope, run:');
    console.log('npm run livelabs:reset -- --confirm-reset');
  } else {
    if (modelExists) {
      await connection.execute(
        `BEGIN
           DBMS_VECTOR.DROP_ONNX_MODEL(model_name => :modelName);
         END;`,
        { modelName },
      );
      console.log(`Dropped LiveLabs embedding model ${modelName}.`);
    }

    for (const tableName of TABLES) {
      if (!existingTables.has(tableName)) continue;
      await connection.execute(`DROP TABLE ${tableName}`);
      console.log(`Dropped ${tableName} into the Oracle recycle bin.`);
    }

    console.log('LiveLabs reset completed. Agent profiles, user memory, and the packaged CSV were not changed.');
    console.log('Run npm run livelabs:install to rebuild and verify the feature.');
  }
} catch (error) {
  console.error('LiveLabs reset failed:', error.code || error.message || error.name);
  process.exitCode = 1;
} finally {
  if (connection) await connection.close();
  await closeLiveLabsPool();
}
