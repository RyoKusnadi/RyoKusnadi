#!/usr/bin/env node
// Regenerates the Writing section in README.md from the live Medium RSS feed.
// Shows the newest posts. Posts whose title or body mention blocked topics
// are skipped so the profile page stays within those limits.

import fs from "node:fs";

const PROFILE_URL = "https://medium.com/@ryo.kusnadi";
const FEED_URL = "https://medium.com/feed/@ryo.kusnadi";
const README_PATH = new URL("../README.md", import.meta.url);
const START_MARKER = "<!-- MY-WRITINGS:START -->";
const END_MARKER = "<!-- MY-WRITINGS:END -->";
const FEATURED_COUNT = 5;
const BLOCKED = /stockbit|cryptocurrenc(?:y|ies)|crypto-snapshot-cli|\bus stocks?\b/i;

function decodeEntities(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function extractTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))<\\/${tag}>`));
  if (!match) return "";
  return decodeEntities((match[1] ?? match[2] ?? "").trim());
}

async function fetchPosts() {
  const res = await fetch(FEED_URL);
  if (!res.ok) {
    throw new Error(`Medium feed fetch failed: ${res.status}`);
  }
  const xml = await res.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];

  return items.map((block) => {
    const content = extractTag(block, "content:encoded");
    return {
      title: extractTag(block, "title"),
      link: extractTag(block, "link").replace(/\?source=.*$/, ""),
      date: new Date(extractTag(block, "pubDate")),
      content,
    };
  });
}

function isBlocked(post) {
  return BLOCKED.test(`${post.title} ${post.link} ${post.content}`);
}

function pickLatest(posts) {
  return posts
    .filter((post) => !Number.isNaN(post.date.getTime()) && !isBlocked(post))
    .sort((a, b) => b.date - a.date)
    .slice(0, FEATURED_COUNT);
}

const fmtDate = (date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function renderSection(posts) {
  const lines = posts.map((post) => `- [${post.title}](${post.link}) · ${fmtDate(post.date)}`);
  return `${lines.join("\n")}

[More on Medium](${PROFILE_URL})`;
}

async function main() {
  const posts = pickLatest(await fetchPosts());
  if (posts.length === 0) {
    console.error("No posts found in Medium feed, leaving README untouched");
    return;
  }

  const section = renderSection(posts);

  const readme = fs.readFileSync(README_PATH, "utf8");
  const startIdx = readme.indexOf(START_MARKER);
  const endIdx = readme.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1) {
    throw new Error("MY-WRITINGS markers not found in README.md");
  }

  const before = readme.slice(0, startIdx + START_MARKER.length);
  const after = readme.slice(endIdx);
  fs.writeFileSync(README_PATH, `${before}\n${section}\n${after}`);
  console.log(`Wrote ${posts.length} posts into Writing.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
