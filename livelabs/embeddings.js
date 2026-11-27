import oracledb from 'oracledb';

const SUPPORTED_PROVIDERS = new Set([
  'database',
  'cohere',
  'googleai',
  'huggingface',
  'ocigenai',
  'openai',
  'vertexai',
  'mistralai',
  'ollama',
  'privateai',
]);
const LOCAL_HOST_PROVIDERS = new Set(['openai', 'ollama', 'privateai']);
const RESERVED_EXTRA_KEYS = new Set(['provider', 'model', 'credential_name', 'url', 'host']);
export const DEFAULT_LIVELABS_EMBEDDING_PROVIDER = 'database';
export const DEFAULT_LIVELABS_EMBEDDING_MODEL = 'LIVELABS_MULTILINGUAL_MODEL';

export class LiveLabsEmbeddingError extends Error {
  constructor(message, code = 'LIVELABS_EMBEDDING_ERROR') {
    super(message);
    this.name = 'LiveLabsEmbeddingError';
    this.code = code;
  }
}

function parseInteger(value, fallback, minimum, maximum, name) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new LiveLabsEmbeddingError(`${name} must be an integer from ${minimum} to ${maximum}.`, 'LIVELABS_CONFIG_INVALID');
  }
  return parsed;
}

function parseExtraParams(value) {
  if (!value?.trim()) return {};
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new LiveLabsEmbeddingError('LIVELABS_EMBEDDING_EXTRA_PARAMS_JSON must contain valid JSON.', 'LIVELABS_CONFIG_INVALID');
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new LiveLabsEmbeddingError('LIVELABS_EMBEDDING_EXTRA_PARAMS_JSON must contain a JSON object.', 'LIVELABS_CONFIG_INVALID');
  }
  for (const key of Object.keys(parsed)) {
    if (RESERVED_EXTRA_KEYS.has(key)) {
      throw new LiveLabsEmbeddingError(`Embedding extra parameters cannot override ${key}.`, 'LIVELABS_CONFIG_INVALID');
    }
  }
  return parsed;
}

export function getLiveLabsEmbeddingConfig(env = process.env) {
  const provider = env.LIVELABS_EMBEDDING_PROVIDER?.trim().toLowerCase()
    || DEFAULT_LIVELABS_EMBEDDING_PROVIDER;
  const model = env.LIVELABS_EMBEDDING_MODEL?.trim()
    || DEFAULT_LIVELABS_EMBEDDING_MODEL;
  if (!SUPPORTED_PROVIDERS.has(provider)) {
    throw new LiveLabsEmbeddingError(`Unsupported LiveLabs embedding provider: ${provider}.`, 'LIVELABS_CONFIG_INVALID');
  }

  const credentialName = env.LIVELABS_EMBEDDING_CREDENTIAL?.trim();
  const url = env.LIVELABS_EMBEDDING_URL?.trim();
  const host = env.LIVELABS_EMBEDDING_HOST?.trim();
  if (provider !== 'database') {
    if (!url) throw new LiveLabsEmbeddingError('Set LIVELABS_EMBEDDING_URL for the remote embedding provider.', 'LIVELABS_CONFIG_INVALID');
    if (!credentialName && host !== 'local') {
      throw new LiveLabsEmbeddingError(
        'Set LIVELABS_EMBEDDING_CREDENTIAL, or use LIVELABS_EMBEDDING_HOST=local with a supported local provider.',
        'LIVELABS_CONFIG_INVALID',
      );
    }
    if (host === 'local' && !LOCAL_HOST_PROVIDERS.has(provider)) {
      throw new LiveLabsEmbeddingError(`${provider} does not support LIVELABS_EMBEDDING_HOST=local.`, 'LIVELABS_CONFIG_INVALID');
    }
  }

  const modelId = `${provider}:${model}`;
  if (modelId.length > 200) {
    throw new LiveLabsEmbeddingError('The LiveLabs provider and model identifier exceeds 200 characters.', 'LIVELABS_CONFIG_INVALID');
  }

  const params = {
    ...parseExtraParams(env.LIVELABS_EMBEDDING_EXTRA_PARAMS_JSON),
    provider,
    model,
  };
  if (provider !== 'database') {
    params.url = url;
    params.transfer_timeout = parseInteger(
      env.LIVELABS_EMBEDDING_TIMEOUT_SECONDS,
      60,
      1,
      300,
      'LIVELABS_EMBEDDING_TIMEOUT_SECONDS',
    );
    if (credentialName) params.credential_name = credentialName;
    if (host) params.host = host;
  }

  return { provider, model, modelId, params, paramsJson: JSON.stringify(params) };
}

export function isLiveLabsEmbeddingConfigured(env = process.env) {
  try {
    getLiveLabsEmbeddingConfig(env);
    return true;
  } catch {
    return false;
  }
}

export async function embedLiveLabsText(connection, text, config = getLiveLabsEmbeddingConfig()) {
  const inputText = typeof text === 'string' ? text.trim() : '';
  if (!inputText) throw new LiveLabsEmbeddingError('Embedding input cannot be empty.', 'LIVELABS_EMBEDDING_INPUT_EMPTY');
  if (Array.from(inputText).length > 4000) {
    throw new LiveLabsEmbeddingError('Embedding input exceeds the Oracle 4,000-character limit.', 'LIVELABS_EMBEDDING_INPUT_TOO_LONG');
  }

  const result = await connection.execute(
    `SELECT DBMS_VECTOR_CHAIN.UTL_TO_EMBEDDING(
              TO_CLOB(:inputText),
              JSON(:paramsJson)
            ) AS EMBEDDING
       FROM DUAL`,
    { inputText, paramsJson: config.paramsJson },
    { outFormat: oracledb.OUT_FORMAT_OBJECT },
  );
  const embedding = result.rows?.[0]?.EMBEDDING;
  if (!embedding) throw new LiveLabsEmbeddingError('The embedding provider returned no vector.', 'LIVELABS_EMBEDDING_EMPTY');
  return embedding;
}
