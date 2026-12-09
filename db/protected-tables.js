export const PRIVATE_TABLES = [
  'AGENT_PROFILES',
  'PERSON_NOTES',
  'PERSON_NOTE_SCOPES',
  'USER_MEMORIES',
  'USER_MEMORY_SCOPES',
  'LIVELABS_IMPORT_RUNS',
  'LIVELABS_WORKSHOPS',
  'DBTOOLS$EXECUTION_HISTORY',
  'WORKSHOP_AGENT_REPORT_V',
];
export const PRIVATE_OBJECT_PREFIXES = ['DM$'];

export function isPrivateTable(name) {
  if (typeof name !== 'string') return false;
  const objectName = name.replaceAll('"', '').split('.').at(-1).toUpperCase();
  return PRIVATE_TABLES.includes(objectName)
    || PRIVATE_OBJECT_PREFIXES.some((prefix) => objectName.startsWith(prefix));
}
export function assertPublicSql(sql) {
  const escapedPrivateNames = PRIVATE_TABLES.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escapedPrivateNames.some((name) => new RegExp(`\\b${name}\\b`, 'i').test(sql))
    || /(?:^|[^A-Za-z0-9_$#])"?DM\$/i.test(sql)) throw new Error('ADB_PRIVATE_TABLE');
}
