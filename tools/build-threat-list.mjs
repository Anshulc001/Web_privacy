import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { sha256 } from "../lib/data-integrity.mjs";
import { canonicalizeThreatHosts, MAX_THREAT_HOSTS, THREAT_DATA_FILE, THREAT_SOURCE } from "../lib/threat-checker.mjs";

const SOURCE_BASE_URL = "https://raw.githubusercontent.com/Phishing-Database/Phishing.Database/master/phishing-domains-ACTIVE/";
const MANIFEST_NAME = "phishing-domains-ACTIVE.manifest.txt";
const CHUNK_NAME_PATTERN = /^phishing-domains-ACTIVE\d+\.txt$/;
const MAX_SOURCE_BYTES = 40_000_000;
const outputDirectory = resolve(import.meta.dirname, "../data");

async function fetchText(url) {
  const response = await fetch(url, { headers: { accept: "text/plain" } });
  if (!response.ok) throw new Error(`Threat list download failed with status ${response.status}: ${url}`);
  const text = await response.text();
  if (text.length > MAX_SOURCE_BYTES) throw new Error("Threat list exceeds the 40 MB safety limit.");
  return text;
}

const manifestText = await fetchText(`${SOURCE_BASE_URL}${MANIFEST_NAME}`);
const chunkNames = [...new Set(manifestText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
if (chunkNames.length === 0) throw new Error("Threat list manifest names no files.");
const invalidChunk = chunkNames.find((name) => !CHUNK_NAME_PATTERN.test(name));
if (invalidChunk) throw new Error(`Threat list manifest names an unexpected file: ${invalidChunk}`);

const lines = [];
let totalLength = 0;
for (const chunkName of chunkNames) {
  const chunkText = await fetchText(`${SOURCE_BASE_URL}${chunkName}`);
  totalLength += chunkText.length;
  if (totalLength > MAX_SOURCE_BYTES) throw new Error("Threat list exceeds the 40 MB safety limit.");
  for (const line of chunkText.split(/\r?\n/)) lines.push(line);
}
if (lines.length < 100) throw new Error("Threat list is unexpectedly small; refusing to build.");

const hosts = canonicalizeThreatHosts(lines.map((line) => line.trim()));
if (hosts.length === 0) throw new Error("No usable phishing hosts were found.");

const selected = hosts.slice(0, MAX_THREAT_HOSTS).sort();

const metadata = {
  version: "1.0.0",
  buildDate: new Date().toISOString(),
  checksum: await sha256(JSON.stringify(selected)),
  source: THREAT_SOURCE.name,
  attribution: THREAT_SOURCE.attribution,
  stats: { parsedHosts: hosts.length, publishedHosts: selected.length },
  data: { hosts: selected }
};

await mkdir(outputDirectory, { recursive: true });
await writeFile(resolve(outputDirectory, THREAT_DATA_FILE), `${JSON.stringify(metadata)}\n`);
console.log(`Built threat list with ${selected.length} hosts from ${lines.length} source lines.`);
