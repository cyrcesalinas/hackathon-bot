import { searchLiveLabs } from './search.js';

function escapeMarkdown(value) {
  return String(value ?? '').replace(/[\\`*_{}\[\]()#+\-.!|>]/g, '\\$&');
}

function safeLiveLabsUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'https:' && url.hostname === 'livelabs.oracle.com' ? url.href : '';
  } catch {
    return '';
  }
}

export function formatLiveLabsResults(results) {
  if (!results.length) {
    return '### LiveLabs matches\n\nNo strong semantic matches were found. Try describing the product or skill you want to learn.';
  }

  const sections = ['### LiveLabs matches'];
  let shown = 0;
  for (const result of results) {
    const title = escapeMarkdown(result.title);
    const url = safeLiveLabsUrl(result.url);
    const description = String(result.description ?? '').trim() || 'No description is available.';
    const heading = url ? `[${title}](${url})` : `**${title}**`;
    const section = `${heading}\n${description}`;
    const candidate = [...sections, section].join('\n\n');
    if (Array.from(candidate).length > 1800) break;
    sections.push(section);
    shown++;
  }
  if (shown < results.length) sections.push(`> Showing ${shown} of ${results.length} matches.`);
  return sections.join('\n\n');
}

export async function runLiveLabsCommand(query, options) {
  return formatLiveLabsResults(await searchLiveLabs(query, options));
}
