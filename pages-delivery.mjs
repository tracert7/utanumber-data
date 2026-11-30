// deploy/pages-delivery-entry.ts
import path from "node:path";
import { fileURLToPath } from "node:url";

// scripts/lib/pages-delivery.ts
import crypto from "node:crypto";

// src/http.ts
async function readBoundedText(response, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Invalid response limit");
  const declaredBytes = Number(response.headers.get("content-length"));
  if (declaredBytes > maxBytes) {
    await response.body?.cancel();
    throw new Error("Response exceeds byte limit");
  }
  if (!response.body) throw new Error("Empty response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) throw new Error("Response exceeds byte limit");
      parts.push(decoder.decode(chunk.value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join("");
  } finally {
    await reader.cancel().catch(() => void 0);
    reader.releaseLock();
  }
}
async function readBoundedJson(response, maxBytes) {
  return JSON.parse(await readBoundedText(response, maxBytes));
}

// src/data-limits.ts
var DATA_LIMITS = {
  catalogBytes: 32 * 1024 * 1024,
  discoveryBytes: 8 * 1024 * 1024,
  providerBytes: 4 * 1024 * 1024,
  sourceBytes: 2e6,
  songs: 2e4,
  monthlySongs: 2e3,
  aliasesPerSong: 100,
  textLength: 2e3,
  urlLength: 4096,
  idLength: 256,
  savedBytes: 2 * 1024 * 1024
};

// scripts/lib/pages-delivery.ts
var pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var delays = [2e3, 4e3, 8e3, 12e3, 2e4];
var object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
async function waitForPagesArtifact(options) {
  const { repository, runId, artifactId, token } = options;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^\d+$/.test(runId) || !/^\d+$/.test(artifactId) || !token)
    throw new Error("Repository, run ID, upload artifact ID and token are required");
  const fetcher = options.fetcher ?? fetch, wait = options.wait ?? pause;
  let consecutive = 0;
  for (let attempt = 1; attempt <= 6; attempt++) {
    let response;
    try {
      response = await fetcher(
        `https://api.github.com/repos/${repository}/actions/runs/${runId}/artifacts?per_page=100`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28"
          },
          redirect: "error",
          signal: AbortSignal.timeout(15e3)
        }
      );
    } catch {
      consecutive = 0;
      options.onAttempt?.({ attempt, state: "transport-failed" });
      if (attempt === 6) throw new Error("Artifact API unavailable after bounded retries");
    }
    if (response) {
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status < 500)
          throw new Error(`Artifact API HTTP ${response.status}; no access workaround`);
        consecutive = 0;
        options.onAttempt?.({ attempt, state: "api-unavailable", status: response.status });
      } else {
        const input = await readBoundedJson(response, DATA_LIMITS.sourceBytes);
        if (!object(input) || !Array.isArray(input.artifacts))
          throw new Error("Invalid artifact metadata response");
        const item = input.artifacts.find(
          (value) => object(value) && String(value.id) === artifactId
        );
        if (item) {
          if (!object(item) || item.name !== "github-pages" || item.expired !== false || typeof item.size_in_bytes !== "number" || item.size_in_bytes <= 0 || object(item.workflow_run) && String(item.workflow_run.id) !== runId)
            throw new Error("Uploaded artifact identity, expiry or size mismatch");
          consecutive++;
          options.onAttempt?.({ attempt, state: "visible", artifactId, consecutive });
          if (consecutive >= 2) return { artifactId, attempts: attempt };
        } else {
          consecutive = 0;
          options.onAttempt?.({ attempt, state: "not-visible-yet", artifactId });
        }
      }
    }
    if (attempt < 6) await wait(delays[attempt - 1]);
  }
  throw new Error(
    "Uploaded github-pages artifact not consistently visible after 6 attempts; rerun deployment only"
  );
}
var allowedFiles = /* @__PURE__ */ new Set(["discovery.json", "title-research.json", "title-reviews.json"]);
async function ensurePublishedNotNewer(options) {
  const expected = Date.parse(options.revision);
  if (!Number.isFinite(expected)) throw new Error("Validated snapshot revision required");
  const response = await (options.fetcher ?? fetch)(
    `https://tracert7.github.io/utanumber-data/discovery.json?preflight=${encodeURIComponent(options.revision)}`,
    { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15e3) }
  );
  if (response.status === 404) {
    await response.body?.cancel();
    return { firstPublication: true };
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Cannot verify current publication: HTTP ${response.status}`);
  }
  const input = await readBoundedJson(response, DATA_LIMITS.discoveryBytes);
  if (!object(input) || typeof input.updatedAt !== "string" || !Number.isFinite(Date.parse(input.updatedAt)))
    throw new Error("Current publication revision is invalid");
  if (Date.parse(input.updatedAt) > expected)
    throw new Error(
      "Refuse older deployment artifact: newer public data already exists; run a fresh workflow"
    );
  return { currentRevision: input.updatedAt };
}
async function verifyPublishedFiles(options) {
  const entries = Object.entries(options.hashes);
  if (!options.hashes["discovery.json"] || !entries.length || entries.some(([name, digest]) => !allowedFiles.has(name) || !/^[a-f0-9]{64}$/.test(digest)))
    throw new Error("Invalid validated-site hash manifest");
  const fetcher = options.fetcher ?? fetch, wait = options.wait ?? pause;
  for (let attempt = 1; attempt <= 5; attempt++) {
    let matched = true;
    for (const [name, expected] of entries) {
      let response;
      try {
        response = await fetcher(
          `https://tracert7.github.io/utanumber-data/${name}?revision=${expected}`,
          {
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(15e3)
          }
        );
      } catch {
        matched = false;
        break;
      }
      if ([401, 403, 429].includes(response.status)) {
        await response.body?.cancel();
        throw new Error(
          `Public delivery HTTP ${response.status}; stopped without access workaround`
        );
      }
      if (!response.ok) {
        await response.body?.cancel();
        matched = false;
        break;
      }
      const body = await readBoundedText(response, DATA_LIMITS.discoveryBytes);
      const actual = crypto.createHash("sha256").update(body).digest("hex");
      if (!response.headers.get("content-type")?.includes("application/json") || response.headers.get("access-control-allow-origin") !== "*" || actual !== expected) {
        matched = false;
        break;
      }
    }
    if (matched) return { attempts: attempt, files: entries.map(([name]) => name) };
    if (attempt < 5) await wait(delays[attempt - 1]);
  }
  throw new Error("Published JSON does not match the validated artifact after bounded retries");
}

// deploy/pages-delivery-entry.ts
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--verify-published")) {
    const hashes = JSON.parse(process.env.EXPECTED_SITE_HASHES ?? "{}");
    console.log(JSON.stringify({ publishedFilesVerified: await verifyPublishedFiles({ hashes }) }));
  } else {
    await ensurePublishedNotNewer({ revision: process.env.PAGES_EXPECTED_REVISION ?? "" });
    const result = await waitForPagesArtifact({
      repository: process.env.GITHUB_REPOSITORY ?? "",
      runId: process.env.GITHUB_RUN_ID ?? "",
      artifactId: process.env.PAGES_ARTIFACT_ID ?? "",
      token: process.env.GITHUB_TOKEN ?? "",
      onAttempt: (status) => console.log(JSON.stringify(status))
    });
    console.log(JSON.stringify({ pagesArtifactReady: true, ...result }));
  }
}
export {
  ensurePublishedNotNewer,
  verifyPublishedFiles,
  waitForPagesArtifact
};
