import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAdbCatalogScan } from '../db/catalog-scan.js';
import { ADB_QUERY_CATALOG, replaceAdbQueryCatalog } from '../db/catalog.js';
import { getPublicAdbCatalog, validateAdbQueryPlan } from '../db/query.js';
import { assertPublicSql, isPrivateTable } from '../db/protected-tables.js';

test('formats catalog scans as compact table sections without approval or warning text', () => {
  const output = formatAdbCatalogScan('ADMIN', [
    {
      name: 'CUSTOMERS',
      objectType: 'TABLE',
      columns: [
        { name: 'CUSTOMER_ID', type: 'number' },
        { name: 'NAME', type: 'text' },
        { name: 'PROFILE_IMAGE', type: 'unsupported' },
      ],
    },
    {
      name: 'ACTIVE_PRODUCTS',
      objectType: 'VIEW',
      columns: [{ name: 'PRODUCT_NAME', type: 'text' }],
    },
  ]);

  assert.match(output, /^\*\*Database catalog — ADMIN\*\*/);
  assert.match(output, /\*\*CUSTOMERS\*\* · Table/);
  assert.match(output, /`CUSTOMER_ID` \(number\) · `NAME` \(text\)/);
  assert.match(output, /\*\*ACTIVE_PRODUCTS\*\* · View/);
  assert.doesNotMatch(output, /PROFILE_IMAGE/);
  assert.doesNotMatch(output, /auto-approved|warning|sensitive/i);
});

test('includes agent profiles in scans, natural-language lookups, and read-only queries', (t) => {
  const previousCatalog = [...ADB_QUERY_CATALOG];
  t.after(() => replaceAdbQueryCatalog(previousCatalog));

  assert.equal(isPrivateTable('"BOT_APP"."AGENT_PROFILES"'), false);
  const output = formatAdbCatalogScan('BOT_APP', [
    { name: 'AGENT_PROFILES', objectType: 'TABLE', columns: [{ name: 'GOAL', type: 'text' }] },
    { name: 'WORKSHOPS', objectType: 'TABLE', columns: [{ name: 'TITLE', type: 'text' }] },
  ]);
  assert.match(output, /AGENT_PROFILES/);
  assert.match(output, /WORKSHOPS/);

  replaceAdbQueryCatalog([{
    id: 'agents',
    source: { owner: 'BOT_APP', name: 'AGENT_PROFILES' },
    allowUnfilteredList: true,
    columns: [{ id: 'goal', sqlName: 'GOAL', type: 'text', selectable: true }],
  }]);
  assert.deepEqual(getPublicAdbCatalog().map((dataset) => dataset.id), ['agents']);
  const plan = validateAdbQueryPlan({ kind: 'list', dataset: 'agents', columns: ['goal'] });
  assert.equal(plan.dataset.source.name, 'AGENT_PROFILES');
  assert.doesNotThrow(() => assertPublicSql('SELECT GOAL FROM AGENT_PROFILES'));
});

test('hides model-generated LiveLabs tables and views from the database catalog', (t) => {
  const previousCatalog = [...ADB_QUERY_CATALOG];
  t.after(() => replaceAdbQueryCatalog(previousCatalog));

  const modelObjects = [
    { name: 'DM$P5LIVELABS_MULTILINGUAL_MODEL', objectType: 'TABLE', columns: [{ name: 'PNAME', type: 'text' }] },
    { name: 'DM$VJLIVELABS_MULTILINGUAL_MODEL', objectType: 'VIEW', columns: [{ name: 'METADATA', type: 'text' }] },
  ];
  for (const object of modelObjects) assert.equal(isPrivateTable(`"BOTWORKSHOP"."${object.name}"`), true);

  const output = formatAdbCatalogScan('BOTWORKSHOP', [
    ...modelObjects,
    { name: 'WORKSHOPS', objectType: 'TABLE', columns: [{ name: 'TITLE', type: 'text' }] },
  ]);
  assert.doesNotMatch(output, /DM\$|LIVELABS_MULTILINGUAL_MODEL/);
  assert.match(output, /WORKSHOPS/);

  replaceAdbQueryCatalog([{
    id: 'model_data',
    source: { owner: 'BOTWORKSHOP', name: modelObjects[0].name },
    columns: [{ id: 'pname', sqlName: 'PNAME', type: 'text', selectable: true }],
  }]);
  assert.deepEqual(getPublicAdbCatalog(), []);
  assert.throws(() => validateAdbQueryPlan({ kind: 'list', dataset: 'model_data', columns: ['pname'] }), /private/);
  assert.throws(() => assertPublicSql('SELECT PNAME FROM "BOTWORKSHOP"."DM$P5LIVELABS_MULTILINGUAL_MODEL"'), /ADB_PRIVATE_TABLE/);
});
