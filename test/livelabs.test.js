import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLiveLabsEmbeddingConfig,
  isLiveLabsEmbeddingConfigured,
} from '../livelabs/embeddings.js';
import { formatLiveLabsResults } from '../livelabs/command.js';
import { parseCsv } from '../livelabs/csv.js';
import { isLiveLabsDbConfigured, resolveLiveLabsDbConfig } from '../livelabs/database.js';
import { assertPublicSql, isPrivateTable } from '../db/protected-tables.js';

test('builds an in-database embedding configuration without credentials', () => {
  const config = getLiveLabsEmbeddingConfig({});
  assert.equal(config.modelId, 'database:LIVELABS_MULTILINGUAL_MODEL');
  assert.deepEqual(config.params, { provider: 'database', model: 'LIVELABS_MULTILINGUAL_MODEL' });
  assert.equal(isLiveLabsEmbeddingConfigured({}), true);
});

test('defaults the LiveLabs database account to the generic ADB account', () => {
  const config = resolveLiveLabsDbConfig({
    ADB_USER: 'BOT_APP',
    ADB_PASSWORD: 'secret',
    ADB_CONNECT_STRING: 'database_low',
    ADB_WALLET_DIR: '/wallet',
    ADB_WALLET_PASSWORD: 'wallet-secret',
  });
  assert.equal(config.user, 'BOT_APP');
  assert.equal(config.password, 'secret');
  assert.equal(config.connectString, 'database_low');
  assert.equal(isLiveLabsDbConfigured({
    ADB_USER: 'BOT_APP',
    ADB_PASSWORD: 'secret',
    ADB_CONNECT_STRING: 'database_low',
    ADB_WALLET_DIR: '/wallet',
    ADB_WALLET_PASSWORD: 'wallet-secret',
  }), true);
});

test('allows a dedicated LiveLabs database account without duplicating wallet settings', () => {
  const config = resolveLiveLabsDbConfig({
    ADB_USER: 'BOT_READONLY',
    ADB_PASSWORD: 'readonly-secret',
    ADB_CONNECT_STRING: 'database_low',
    ADB_WALLET_DIR: '/wallet',
    ADB_WALLET_PASSWORD: 'wallet-secret',
    LIVELABS_DB_USER: 'BOT_LIVELABS',
    LIVELABS_DB_PASSWORD: 'livelabs-secret',
  });
  assert.equal(config.user, 'BOT_LIVELABS');
  assert.equal(config.password, 'livelabs-secret');
  assert.equal(config.walletLocation, '/wallet');
});

test('requires a credential or supported local host for remote embeddings', () => {
  assert.equal(isLiveLabsEmbeddingConfigured({
    LIVELABS_EMBEDDING_PROVIDER: 'ocigenai',
    LIVELABS_EMBEDDING_MODEL: 'cohere.embed-multilingual-v3.0',
    LIVELABS_EMBEDDING_URL: 'https://example.com/embed',
  }), false);
  assert.throws(() => getLiveLabsEmbeddingConfig({
    LIVELABS_EMBEDDING_PROVIDER: 'ocigenai',
    LIVELABS_EMBEDDING_MODEL: 'cohere.embed-multilingual-v3.0',
    LIVELABS_EMBEDDING_URL: 'https://example.com/embed',
    LIVELABS_EMBEDDING_HOST: 'local',
  }), /does not support/);
});

test('keeps core embedding parameters authoritative', () => {
  assert.throws(() => getLiveLabsEmbeddingConfig({
    LIVELABS_EMBEDDING_PROVIDER: 'database',
    LIVELABS_EMBEDDING_MODEL: 'MODEL_A',
    LIVELABS_EMBEDDING_EXTRA_PARAMS_JSON: '{"model":"MODEL_B"}',
  }), /cannot override model/);
});

test('formats semantic matches for Discord and escapes title markdown', () => {
  const answer = formatLiveLabsResults([
    {
      title: 'AI *Vector* Search',
      description: 'Learn semantic similarity.',
      url: 'https://livelabs.oracle.com/ords/dbpm/r/livelabs/view-workshop?wid=123',
    },
    { title: 'Oracle APEX', description: '' },
  ]);
  assert.match(answer, /^### LiveLabs matches/);
  assert.match(answer, /\[AI \\\*Vector\\\* Search\]\(https:\/\/livelabs\.oracle\.com\//);
  assert.match(answer, /No description is available/);
  assert.ok(Array.from(answer).length <= 1800);
});

test('does not render untrusted workshop URLs as Discord links', () => {
  const answer = formatLiveLabsResults([
    { title: 'Unsafe result', description: 'Description', url: 'https://example.com/phishing' },
  ]);
  assert.match(answer, /\*\*Unsafe result\*\*/);
  assert.doesNotMatch(answer, /example\.com/);
});

test('keeps LiveLabs tables out of generic database queries', () => {
  assert.equal(isPrivateTable('LIVELABS_IMPORT_RUNS'), true);
  assert.equal(isPrivateTable('LIVELABS_WORKSHOPS'), true);
  assert.throws(() => assertPublicSql('SELECT * FROM LIVELABS_IMPORT_RUNS'), /PRIVATE_TABLE/);
  assert.throws(() => assertPublicSql('SELECT TITLE FROM LIVELABS_WORKSHOPS'), /PRIVATE_TABLE/);
});

test('parses quoted commas, escaped quotes, and multiline descriptions', () => {
  assert.deepEqual(parseCsv([
    'Title,Description,URL',
    'Simple,One line,https://livelabs.oracle.com/example',
    '"REST, APIs","Build ""secure"" endpoints.\nThen test them.",https://livelabs.oracle.com/rest',
    '',
  ].join('\r\n')), [
    ['Title', 'Description', 'URL'],
    ['Simple', 'One line', 'https://livelabs.oracle.com/example'],
    ['REST, APIs', 'Build "secure" endpoints.\nThen test them.', 'https://livelabs.oracle.com/rest'],
  ]);
});
