// Draws the cumulative commits and merged pull requests of one user, as two SVG files.
// Needs GH_TOKEN. Only totals are written: no repository name, no commit message.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const USER = "vualdirr1", ORG = "oppidum-mc";
const START = Date.UTC(2026, 7, 1), DAY = 864e5;
const H = { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: "application/vnd.github+json" };

async function all(path, pick = (j) => j) {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await fetch(`https://api.github.com/${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`, { headers: H });
    if (r.status === 409) return out; // empty repository
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const items = pick(await r.json());
    out.push(...items);
    if (items.length < 100) return out;
  }
}

const [own, org, prs] = await Promise.all([
  all(`users/${USER}/repos?type=owner`),
  all(`orgs/${ORG}/repos?type=all`),
  all(`search/issues?q=author:${USER}+type:pr+is:merged`, (j) => j.items),
]);
const repos = new Set([...own, ...org].filter((r) => !r.fork).map((r) => r.full_name));
for (const p of prs) repos.add(p.repository_url.split("/repos/")[1]);
// The profile repository is left out: its automatic updates are not work.
repos.delete(`${USER}/${USER}`);
const lists = await Promise.all([...repos].map((r) => all(`repos/${r}/commits?author=${USER}`)));
const commits = new Map(lists.flat().map((c) => [c.sha, Date.parse(c.commit.author.date)]));

const now = Date.now(), days = Math.ceil((now - START) / DAY);
const cumul = (times) => Array.from({ length: days + 1 }, (_, d) => times.filter((t) => t <= START + d * DAY).length);
const series = [
  { name: "commits", v: cumul([...commits.values()]) },
  { name: "merged PRs", v: cumul(prs.map((p) => Date.parse(p.pull_request.merged_at))) },
];
console.log(`repositories ${repos.size}, commits ${commits.size}, merged PRs ${prs.length}`);

// A token that expired or lost its access sees fewer repositories: keep the last chart rather than publish a wrong one.
if (existsSync("activity-light.svg")) {
  const old = readFileSync("activity-light.svg", "utf8").match(/aria-label="(\d+) commits, (\d+) merged PRs/);
  if (old && (commits.size < old[1] * 0.9 || prs.length < old[2] * 0.9))
    throw new Error(`Totals dropped (${old[1]} commits and ${old[2]} merged PRs before). Check the ACTIVITY_TOKEN secret.`);
}

const W = 840, Ht = 360, L = 56, R = 130, T = 64, B = 44;
const max = Math.max(...series[0].v, 1);
const step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => max / s <= 5) ?? 10000;
const top = Math.ceil(max / step) * step;
const x = (d) => +(L + (d / days) * (W - L - R)).toFixed(1);
const y = (n) => +(Ht - B - (n / top) * (Ht - T - B)).toFixed(1);
const themes = {
  light: { bg: "#ffffff", ink: "#191919", soft: "#666666", grid: "#e5e5e5", c: ["#257de0", "#f47230"] },
  dark: { bg: "#0d1117", ink: "#efefef", soft: "#9c9c9c", grid: "#262c36", c: ["#338ced", "#e76624"] },
};
for (const [mode, t] of Object.entries(themes)) {
  let g = "";
  for (let n = 0; n <= top; n += step)
    g += `<path d="M${L} ${y(n)}H${W - R}" stroke="${t.grid}"/><text x="${L - 10}" y="${y(n) + 4}" text-anchor="end" fill="${t.soft}">${n.toLocaleString("en-US")}</text>`;
  const months = [];
  for (let d = new Date(START); +d <= now; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(new Date(d));
  const every = Math.ceil(months.length / 8);
  months.forEach((d, i) => {
    if (i % every === 0) g += `<text x="${x((d - START) / DAY)}" y="${Ht - 18}" fill="${t.soft}">${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}${d.getUTCMonth() === 0 ? " " + d.getUTCFullYear() : ""}</text>`;
  });
  series.forEach((s, i) => {
    const pts = s.v.map((n, d) => `${x(d)} ${y(n)}`), end = s.v.at(-1);
    g += `<path d="M${pts.join("L")}L${x(days)} ${y(0)}L${x(0)} ${y(0)}Z" fill="${t.c[i]}" opacity=".1"/>`
      + `<path d="M${pts.join("L")}" fill="none" stroke="${t.c[i]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
      + `<circle cx="${x(days)}" cy="${y(end)}" r="5" fill="${t.c[i]}" stroke="${t.bg}" stroke-width="2"/>`
      + `<text x="${x(days) + 12}" y="${y(end) + 4}" fill="${t.ink}"><tspan font-weight="600">${end.toLocaleString("en-US")}</tspan> ${s.name}</text>`;
  });
  writeFileSync(`activity-${mode}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Ht}" width="${W}" height="${Ht}" role="img" aria-label="${series.map((s) => `${s.v.at(-1)} ${s.name}`).join(", ")} since August 2026" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="13"><rect width="${W}" height="${Ht}" rx="8" fill="${t.bg}"/><text x="${L}" y="32" font-size="16" font-weight="600" fill="${t.ink}">My activity, all projects</text><text x="${W - 20}" y="32" text-anchor="end" font-size="12" fill="${t.soft}">Updated every Monday around 8 am (Paris) · Last: ${new Date(now).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Europe/Paris" })}</text>${g}</svg>\n`);
}
