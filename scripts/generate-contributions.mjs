#!/usr/bin/env node
// Regenerates the open-source contribution log from real pull requests
// (merged or still open), instead of a hand-maintained list of repos.
//
// The full tables go to CONTRIBUTIONS.md. README.md only gets the one-line
// summary between the OSS-SUMMARY markers, so a run cannot overwrite the
// rest of the profile layout.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME = "RyoKusnadi";
const TOKEN = process.env.GITHUB_TOKEN;
const README_PATH = new URL("../README.md", import.meta.url);
const CONTRIBUTIONS_PATH = new URL("../CONTRIBUTIONS.md", import.meta.url);
const SUMMARY_START = "<!-- OSS-SUMMARY:START -->";
const SUMMARY_END = "<!-- OSS-SUMMARY:END -->";

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun && !TOKEN) {
  console.error("GITHUB_TOKEN env var is required");
  process.exit(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ghApi(apiPath) {
  const headers = {
    Authorization: `Bearer ${TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.github.com${apiPath}`, { headers });
    if (res.ok) return res.json();
    const body = await res.text();
    const rateLimited = res.status === 429 || /rate limit/i.test(body);
    if (!rateLimited || attempt >= 5) {
      throw new Error(`GitHub API ${apiPath} failed: ${res.status} ${body}`);
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : attempt * 20000;
    console.error(`GitHub API ${res.status} on ${apiPath}, retrying in ${Math.round(waitMs / 1000)}s (attempt ${attempt})`);
    await sleep(waitMs);
  }
}

async function searchPRs(state) {
  const items = [];
  let page = 1;
  for (;;) {
    const query = `author:${USERNAME} type:pr is:${state}`;
    const data = await ghApi(
      `/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`,
    );
    items.push(...data.items);
    if (data.items.length < 100) break;
    page += 1;
    await sleep(2000);
  }
  return items;
}

// Concise "what I fixed" blurbs, keyed by "owner/repo#number". Falls back to
// the PR title when a PR has no entry here.
const DESCRIPTIONS = {
  "stackql/stackql#847": "Added unit tests for the `sqlrewrite` package",
  "containers/kubernetes-mcp-server#1502": "Added a metric that tracks in-flight MCP requests",
  "dagucloud/dagu#3185": "Fixed the dirlock so only one contender can take over a stale lock",
  "OrlojHQ/orloj#179": "Added a built-in durable Postgres audit sink",
  "tailscale/tsidp#202": "Added a `-login-server` flag for custom control servers",
  "modelcontextprotocol/go-sdk#563": "Added PKCE check support to OAuth",
  "labstack/echo#2461": "Added Skipper unit tests for BasicAuth and clearer BasicAuthValidator docs",
  "daixiang0/gci#178": "Added an alias import section",
};

export async function findContributedPRs() {
  // "merged" + "open" covers real/active contributions; closed-and-unmerged
  // (rejected/abandoned) PRs are intentionally left out.
  const [merged, open] = await Promise.all([searchPRs("merged"), searchPRs("open")]);

  const prs = [];
  for (const [items, isMerged] of [
    [merged, true],
    [open, false],
  ]) {
    for (const item of items) {
      const repo = item.repository_url.replace("https://api.github.com/repos/", "");
      if (repo.startsWith(`${USERNAME}/`)) continue;
      const date = (isMerged ? item.pull_request?.merged_at ?? item.closed_at : item.updated_at).slice(0, 10);
      prs.push({
        repo,
        number: item.number,
        url: item.html_url,
        merged: isMerged,
        date,
        description: DESCRIPTIONS[`${repo}#${item.number}`] ?? item.title,
      });
    }
  }
  return sortPrs(prs);
}

// Date descending. Repo and number keep same-day rows from swapping between runs.
export function sortPrs(prs) {
  return [...prs].sort((a, b) => b.date.localeCompare(a.date) || a.repo.localeCompare(b.repo) || b.number - a.number);
}

function renderTable(prLabel, prs) {
  const rows = prs.map((pr, i) => {
    const [, name] = pr.repo.split("/");
    return `| ${i + 1} | [${name}](https://github.com/${pr.repo}) | [#${pr.number}](${pr.url}) | ${pr.description.replaceAll("|", "\\|")} | ${pr.date} |`;
  });
  return `| No | Project | ${prLabel} | Description | Last Update |
|---|---|---|---|---|
${rows.join("\n")}`;
}

// Hand-picked merged PRs shown above the full log ("owner/repo#number").
const FEATURED_PRS = [
  "treeverse/lakeFS#10590",
  "google/adk-go#2115",
  "k3s-io/kine#822",
  "dagucloud/dagu#3503",
];

function replaceBetween(text, startMarker, endMarker, body) {
  const start = text.indexOf(startMarker);
  const end = text.indexOf(endMarker);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Markers ${startMarker} not found in README.md`);
  }
  return `${text.slice(0, start + startMarker.length)}\n${body}\n${text.slice(end)}`;
}

function renderFeatured(prs) {
  const cards = FEATURED_PRS.map((key) => prs.find((p) => p.merged && `${p.repo}#${p.number}` === key))
    .filter(Boolean)
    .map((pr) => {
      const name = pr.repo.split("/")[1];
      return `<td width="50%" valign="top">
<a href="https://github.com/${pr.repo}"><b>${name}</b></a> · <a href="${pr.url}">#${pr.number}</a><br>
${pr.description.replaceAll("<", "&lt;")}<br>
<sub>✅ merged ${pr.date}</sub>
</td>`;
    });
  if (!cards.length) return "";
  const rows = [];
  for (let i = 0; i < cards.length; i += 2) rows.push(`<tr>\n${cards.slice(i, i + 2).join("\n")}\n</tr>`);
  return `<table>\n${rows.join("\n")}\n</table>`;
}

export function partition(prs, now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  const cutoffDate = cutoff.toISOString().slice(0, 10);
  const ordered = sortPrs(prs);

  const recentMerged = ordered.filter((p) => p.merged && p.date >= cutoffDate);
  const opened = ordered.filter((p) => !p.merged);
  const old = ordered.filter((p) => p.merged && p.date < cutoffDate);
  const projectCount = new Set(recentMerged.map((p) => p.repo)).size;
  return { recentMerged, opened, old, projectCount, cutoffDate };
}

export function renderSummary(mergedCount, projectCount) {
  const prWord = mergedCount === 1 ? "pull request" : "pull requests";
  const projectWord = projectCount === 1 ? "project" : "projects";
  return `**${mergedCount}** merged ${prWord} across **${projectCount}** ${projectWord} in the last year.`;
}

export function applyReadmeSummary(readme, mergedCount, projectCount) {
  return replaceBetween(readme, SUMMARY_START, SUMMARY_END, renderSummary(mergedCount, projectCount));
}

function renderSections(recentMerged, opened, old) {
  // Long lists are collapsed into <details> so the file stays scannable.
  const sections = [
    ["Merged PRs (Last 1 Year)", "My Merged PR", recentMerged, true],
    ["Opened PRs (Last 1 Year)", "My Opened PR", opened, true],
    ["Old PRs", "My Merged PR", old, true],
  ]
    .filter(([, , list]) => list.length)
    .map(([title, label, list, collapsible]) =>
      collapsible
        ? `<details>\n<summary><b>${title}</b> (${list.length})</summary>\n\n${renderTable(label, list)}\n\n</details>`
        : `<h4 align="center">${title}</h4>\n\n${renderTable(label, list)}`,
    );

  return sections.length
    ? sections.join("\n\n")
    : `<p align="center"><sub>No pull requests to external repositories yet.</sub></p>`;
}

export function buildContributionsDocument(prs, now = new Date()) {
  const { recentMerged, opened, old } = partition(prs, now);
  const featured = renderFeatured(prs);
  const featuredBlock = featured ? `## Selected pull requests\n\n${featured}\n\n` : "";
  const tables = renderSections(recentMerged, opened, old);

  return `# Open source contributions

Pull requests opened by [Ryo Kusnadi](https://github.com/${USERNAME}) in other people's repositories. The profile [README](./README.md) keeps a one-line count of merged pull requests from the last year. This file is regenerated by \`scripts/generate-contributions.mjs\`.

${featuredBlock}## All contributions

${tables}

[Back to the profile](./README.md)
`;
}

async function main() {
  const readme = fs.readFileSync(README_PATH, "utf8");
  if (!readme.includes(SUMMARY_START) || !readme.includes(SUMMARY_END)) {
    throw new Error("OSS-SUMMARY markers not found in README.md");
  }

  const prs = await findContributedPRs();
  const { recentMerged, projectCount } = partition(prs);
  const contributions = buildContributionsDocument(prs);
  const updatedReadme = applyReadmeSummary(readme, recentMerged.length, projectCount);

  fs.writeFileSync(CONTRIBUTIONS_PATH, contributions);
  fs.writeFileSync(README_PATH, updatedReadme);
  console.log(
    `Wrote ${prs.length} pull requests (${recentMerged.length} merged across ${projectCount} projects in the last year).`,
  );
}

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
