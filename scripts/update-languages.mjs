import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const colors = ['#83b9ef', '#a89be9', '#74c9b3', '#e6bb78', '#e68d9e', '#9aacc4'];
const escape = (text) => text.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);

export function renderCard(totals) {
  const ranked = [...totals].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  const top = ranked.slice(0, 5);
  const other = ranked.slice(5).reduce((sum, [, bytes]) => sum + bytes, 0);
  if (other) top.push(['Other', other]);
  const total = ranked.reduce((sum, [, bytes]) => sum + bytes, 0);
  if (!total) throw new Error('No language data was available. Check the token and selected repositories.');

  let offset = 24;
  const bar = top.map(([, bytes], i) => {
    const width = 412 * bytes / total;
    const segment = `<rect x="${offset}" y="53" width="${width}" height="8" fill="${colors[i]}"/>`;
    offset += width;
    return segment;
  }).join('');
  const legend = top.map(([lang, bytes], i) => {
    const x = 24 + (i % 2) * 208;
    const y = 86 + Math.floor(i / 2) * 23;
    return `<circle cx="${x + 4}" cy="${y - 4}" r="4" fill="${colors[i]}"/><text x="${x + 15}" y="${y}">${escape(lang)} ${(bytes * 100 / total).toFixed(1)}%</text>`;
  }).join('');
  const height = 88 + Math.ceil(top.length / 2) * 23;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="${height}" viewBox="0 0 460 ${height}" role="img" aria-labelledby="title">
  <title id="title">Most Used Languages by GitHub-classified code bytes</title>
  <rect x=".5" y=".5" width="459" height="${height - 1}" rx="10" fill="#0d1117" stroke="#35445b"/>
  <text x="24" y="34" fill="#9bc9fa" font-family="system-ui, sans-serif" font-size="19" font-weight="700">Most Used Languages</text>
  <defs><clipPath id="bar"><rect x="24" y="53" width="412" height="8" rx="4"/></clipPath></defs>
  <g clip-path="url(#bar)">${bar}</g>
  <g fill="#c6d5e8" font-family="system-ui, sans-serif" font-size="13">${legend}</g>
</svg>\n`;
}

async function updateCard() {
  const { LANGUAGE_STATS_TOKEN: token, GITHUB_REPOSITORY_OWNER: owner, GITHUB_REPOSITORY: profileRepo } = process.env;
  if (!token || !owner || !profileRepo) throw new Error('Configure the LANGUAGE_STATS_TOKEN repository secret and run in GitHub Actions.');

  async function readApi(path) {
    let response;
    try {
      response = await fetch(`https://api.github.com${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new Error('GitHub API connection failed.');
    }
    if (!response.ok) throw new Error(`GitHub API returned HTTP ${response.status}.`);
    return response.json();
  }

  const totals = new Map();
  for (let page = 1; ; page++) {
    const repos = await readApi(`/user/repos?affiliation=owner&per_page=100&page=${page}`);
    for (const repo of repos) {
      if (repo.owner.login.toLowerCase() !== owner.toLowerCase() ||
          repo.full_name.toLowerCase() === profileRepo.toLowerCase() || repo.fork) continue;
      const stats = await readApi(`/repos/${encodeURIComponent(repo.owner.login)}/${encodeURIComponent(repo.name)}/languages`);
      for (const [name, bytes] of Object.entries(stats)) {
        if (Number.isSafeInteger(bytes) && bytes > 0) totals.set(name, (totals.get(name) || 0) + bytes);
      }
    }
    if (repos.length < 100) break;
  }
  await writeFile('assets/languages.svg', renderCard(totals));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  updateCard().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
