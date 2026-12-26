import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const query = `query {
  user(login: "GUSTAV0DEDEUS") {
    repositories(first: 100, privacy: PUBLIC, isFork: false, ownerAffiliations: OWNER) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 20, orderBy: {field: SIZE, direction: DESC}) {
          totalSize
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
  }
}`;
const response = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query }),
});
if (!response.ok) throw Error(`GitHub API returned ${response.status}`);
const { data, errors } = await response.json();
if (errors) throw Error(errors.map(e => e.message).join(', '));
const { repositories, contributionsCollection } = data.user;
assert.equal(repositories.nodes.length, repositories.totalCount, 'Paginate the repository query before publishing');

const days = contributionsCollection.contributionCalendar.weeks.flatMap(week => week.contributionDays);
const totals = new Map();
for (const { date, contributionCount } of days) {
  const month = date.slice(0, 7);
  totals.set(month, (totals.get(month) ?? 0) + contributionCount);
}
const months = [...totals].slice(-12);
assert.equal(months.length, 12);
const active = days.filter(d => d.date.slice(0, 7) >= months[0][0] && d.contributionCount > 0);
const dateLabel = new Date(days.at(-1).date).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

const languages = new Map();
let bytes = 0, stars = 0;
for (const repo of repositories.nodes) {
  stars += repo.stargazerCount;
  bytes += repo.languages.totalSize;
  for (const { node, size } of repo.languages.edges) {
    const prior = languages.get(node.name)?.size ?? 0;
    languages.set(node.name, { name: node.name, color: node.color || '#aaa', size: prior + size });
  }
}
const top = [...languages.values()].sort((a, b) => b.size - a.size).slice(0, 5);
top.push({ name: 'Other', color: '#8a8989', size: bytes - top.reduce((sum, lang) => sum + lang.size, 0) });
assert.ok(bytes > 0 && top.every(lang => lang.size >= 0));

function text(x, y, label, size = 16, color = '#fffafa', anchor = 'start') {
  const value = String(label).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${value}</text>`;
}
function chart(name, width, height, title, content) {
  writeFileSync(`assets/${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif">
<title>${title}</title>
<rect width="100%" height="100%" fill="#161616" rx="12"/>
${text(24, 37, title, 21)}
${content}
</svg>\n`);
}

const metrics = [
  ['Public repos', repositories.totalCount], ['Stars earned', stars],
  ['Contributions', months.reduce((sum, [, n]) => sum + n, 0)], ['Active days', active.length],
];
chart('overview', 470, 236, 'GitHub overview', metrics.map(([label, value], i) => {
  const x = 24 + (i % 2) * 224, y = 86 + Math.floor(i / 2) * 74;
  return text(x, y, value, 34) + text(x, y + 22, label, 16, '#cbc8c8');
}).join('\n') + text(24, 216, 'Contributions and active days · 12 months', 13, '#b6b2b2') + text(446, 216, dateLabel, 13, '#b6b2b2', 'end'));

let offset = 24;
chart('languages', 470, 236, 'Languages by code size', top.map(({name, color, size}, i) => {
  const width = 422 * size / bytes;
  const x = 24 + (i % 2) * 238, y = 116 + Math.floor(i / 2) * 38;
  const bar = `<rect x="${offset}" y="65" width="${width}" height="12" fill="${color}"/>`;
  offset += width;
  return bar + `<circle cx="${x + 5}" cy="${y - 5}" r="5" fill="${color}"/>` +
    text(x + 19, y, name) + text(i % 2 ? 446 : 235, y, (100 * size / bytes).toFixed(1) + '%', 16, '#cbc8c8', 'end');
}).join('\n'));

const max = Math.max(1, ...months.map(([, n]) => n));
const points = months.map(([month, n], i) => ({
  x: 44 + i * 78, y: 187 - Math.round(105 * n / max), n,
  label: new Date(month + '-01').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
}));
const path = points.map(p => `${p.x},${p.y}`).join(' ');
chart('activity', 946, 248, 'Monthly contributions',
  text(922, 37, 'Through ' + dateLabel, 15, '#cbc8c8', 'end') +
  `<path d="M44 187 L${path} L902 187Z" fill="#2b2b2b"/>
  <polyline points="${path}" stroke="#fffafa" stroke-width="2" fill="none"/>` +
  points.map(({ x, y, n, label }) =>
    `<circle cx="${x}" cy="${y}" r="4" fill="#fffafa"/>` +
    text(x, y - 14, n, 21, '#fffafa', 'middle') + text(x, 222, label, 20, '#cbc8c8', 'middle')
  ).join('\n'));
