import oracledb from 'oracledb';
import { getLiveLabsPool, isLiveLabsDbConfigured } from './database.js';
import {
  embedLiveLabsText,
  getLiveLabsEmbeddingConfig,
  isLiveLabsEmbeddingConfigured,
  LiveLabsEmbeddingError,
} from './embeddings.js';

export class LiveLabsSearchError extends Error {
  constructor(userMessage, code = 'LIVELABS_SEARCH_ERROR', cause) {
    super(code, cause ? { cause } : undefined);
    this.name = 'LiveLabsSearchError';
    this.userMessage = userMessage;
    this.code = code;
  }
}

function parseResultLimit(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 5;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 10 ? parsed : 5;
}

function parseMaxDistance(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 2;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 2 ? parsed : 2;
}

export function isLiveLabsSearchConfigured(env = process.env) {
  return isLiveLabsDbConfigured(env) && isLiveLabsEmbeddingConfigured(env);
}

export async function searchLiveLabs(query, options = {}) {
  const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 500) : '';
  if (!cleanQuery) throw new LiveLabsSearchError('Enter what you want to learn.', 'LIVELABS_QUERY_EMPTY');
  if (!isLiveLabsDbConfigured(options.env ?? process.env)) {
    throw new LiveLabsSearchError('The LiveLabs database connection is not configured yet.', 'LIVELABS_DB_NOT_CONFIGURED');
  }

  let config;
  try {
    config = getLiveLabsEmbeddingConfig(options.env ?? process.env);
  } catch (error) {
    if (error instanceof LiveLabsEmbeddingError) {
      throw new LiveLabsSearchError('LiveLabs semantic search is not configured yet. Contact the bot administrator.', error.code, error);
    }
    throw error;
  }

  const limit = parseResultLimit(options.limit ?? process.env.LIVELABS_RESULT_LIMIT);
  const maxDistance = parseMaxDistance(options.maxDistance ?? process.env.LIVELABS_MAX_DISTANCE);
  const pool = await getLiveLabsPool(options.env ?? process.env);
  const connection = await pool.getConnection();

  try {
    connection.callTimeout = 90000;
    const ready = await connection.execute(
      `SELECT COUNT(*) AS READY_COUNT
         FROM LIVELABS_WORKSHOPS
        WHERE ACTIVE = 'Y'
          AND EMBEDDING_STATUS = 'ready'
          AND EMBEDDING IS NOT NULL
          AND EMBEDDING_MODEL = :modelId`,
      { modelId: config.modelId },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
    if (!ready.rows?.[0]?.READY_COUNT) {
      throw new LiveLabsSearchError(
        'The LiveLabs catalog has not been embedded with the configured model yet. Contact the bot administrator.',
        'LIVELABS_EMBEDDINGS_NOT_READY',
      );
    }

    const queryEmbedding = await embedLiveLabsText(connection, cleanQuery, config);
    const result = await connection.execute(
      `SELECT WORKSHOP_ID, TITLE, DESCRIPTION, WORKSHOP_URL, DISTANCE
         FROM (
           SELECT WORKSHOP_ID,
                  TITLE,
                  DBMS_LOB.SUBSTR(DESCRIPTION, 1000, 1) AS DESCRIPTION,
                  WORKSHOP_URL,
                  VECTOR_DISTANCE(EMBEDDING, :queryEmbedding, COSINE) AS DISTANCE
             FROM LIVELABS_WORKSHOPS
            WHERE ACTIVE = 'Y'
              AND EMBEDDING_STATUS = 'ready'
              AND EMBEDDING IS NOT NULL
              AND EMBEDDING_MODEL = :modelId
            ORDER BY DISTANCE
         )
        WHERE ROWNUM <= :resultLimit`,
      {
        queryEmbedding: { type: oracledb.DB_TYPE_VECTOR, val: queryEmbedding },
        modelId: config.modelId,
        resultLimit: limit,
      },
      { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: limit },
    );

    return result.rows
      .map((row) => ({
        id: row.WORKSHOP_ID,
        title: row.TITLE,
        description: row.DESCRIPTION ?? '',
        url: row.WORKSHOP_URL ?? '',
        distance: Number(row.DISTANCE),
      }))
      .filter((row) => row.distance <= maxDistance);
  } catch (error) {
    if (error instanceof LiveLabsSearchError) throw error;
    if (error instanceof LiveLabsEmbeddingError) {
      throw new LiveLabsSearchError('The LiveLabs query could not be embedded right now. Please try again later.', error.code, error);
    }
    throw new LiveLabsSearchError('The LiveLabs search could not be completed right now. Please try again later.', 'LIVELABS_QUERY_FAILED', error);
  } finally {
    await connection.close();
  }
}
