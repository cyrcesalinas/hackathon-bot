import 'dotenv/config';
import oracledb from 'oracledb';
import { getLiveLabsPool, closeLiveLabsPool } from '../livelabs/database.js';
import {
  DEFAULT_LIVELABS_EMBEDDING_MODEL,
  embedLiveLabsText,
  getLiveLabsEmbeddingConfig,
} from '../livelabs/embeddings.js';

const FILE_NAME = 'all_MiniLM_L12_v2.onnx';
const DEFAULT_OBJECT_URI = [
  'https://adwc4pm.objectstorage.us-ashburn-1.oci.customer-oci.com',
  '/p/eLddQappgBJ7jNi6Guz9m9LOtYe2u8LWY19GfgU8flFK4N9YgP4kTlrE9Px3pE12',
  '/n/adwc4pm/b/OML-Resources/o/',
  FILE_NAME,
].join('');
const directoryName = process.env.LIVELABS_ONNX_DIRECTORY?.trim() || 'DATA_PUMP_DIR';
const objectUri = process.env.LIVELABS_ONNX_OBJECT_URI?.trim() || DEFAULT_OBJECT_URI;

const config = getLiveLabsEmbeddingConfig();
if (config.provider !== 'database') {
  console.log(`LiveLabs uses the remote ${config.provider} provider; no in-database model is required.`);
  process.exit(0);
}

const modelName = config.model || DEFAULT_LIVELABS_EMBEDDING_MODEL;
if (!/^[A-Za-z][A-Za-z0-9_$#]{0,127}$/.test(modelName)) {
  throw new Error('LIVELABS_DATABASE_MODEL_NAME_INVALID');
}

let connection;
try {
  const pool = await getLiveLabsPool();
  connection = await pool.getConnection();
  connection.callTimeout = 10 * 60 * 1000;

  const existingModel = await connection.execute(
    'SELECT MODEL_NAME FROM USER_MINING_MODELS WHERE MODEL_NAME = :modelName',
    { modelName: modelName.toUpperCase() },
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );

  if (existingModel.rows.length) {
    console.log(`LiveLabs embedding model ${modelName} is already installed.`);
  } else {
    const existingFile = await connection.execute(
      `SELECT OBJECT_NAME
         FROM TABLE(DBMS_CLOUD.LIST_FILES(:directoryName))
        WHERE OBJECT_NAME = :fileName`,
      { directoryName, fileName: FILE_NAME },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );

    if (!existingFile.rows.length) {
      console.log(`Downloading Oracle's pre-built ${FILE_NAME} model into ADB.`);
      await connection.execute(
        `BEGIN
           DBMS_CLOUD.GET_OBJECT(
             credential_name => NULL,
             directory_name => :directoryName,
             object_uri => :objectUri
           );
         END;`,
        { directoryName, objectUri },
      );
    }

    console.log(`Loading ${modelName} into Oracle AI Database.`);
    await connection.execute(
      `BEGIN
         DBMS_VECTOR.LOAD_ONNX_MODEL(
           directory => :directoryName,
           file_name => :fileName,
           model_name => :modelName
         );
       END;`,
      { directoryName, fileName: FILE_NAME, modelName },
    );
  }

  const vector = await embedLiveLabsText(connection, 'Oracle LiveLabs semantic search', config);
  console.log(`LiveLabs embedding model verified with a ${vector.length}-dimension vector.`);
} catch (error) {
  console.error('LiveLabs model setup failed:', error.code || error.message || error.name);
  process.exitCode = 1;
} finally {
  if (connection) await connection.close();
  await closeLiveLabsPool();
}
