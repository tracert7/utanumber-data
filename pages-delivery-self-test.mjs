import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  waitForPagesArtifact,
  verifyPublishedFiles,
  ensurePublishedNotNewer,
} from './pages-delivery.mjs';

export async function testPagesDelivery() {
  await assert.rejects(
    () =>
      ensurePublishedNotNewer({
        revision: '2026-11-29T00:00:00Z',
        fetcher: async () => new Response(JSON.stringify({ updatedAt: '2026-11-30T00:00:00Z' })),
      }),
    /Refuse older/,
  );
  const item = {
    id: 123,
    name: 'github-pages',
    expired: false,
    size_in_bytes: 42,
    workflow_run: { id: 456 },
  };
  const base = {
    repository: 'fixture/repo',
    runId: '456',
    artifactId: '123',
    token: 'offline-fixture',
    wait: async () => {},
  };
  let calls = 0;
  const result = await waitForPagesArtifact({
    ...base,
    fetcher: async () => {
      calls++;
      return new Response(JSON.stringify({ artifacts: calls < 3 ? [] : [item] }));
    },
  });
  assert.equal(result.attempts, 4);
  for (const status of [401, 403, 429]) {
    let denied = 0;
    await assert.rejects(() =>
      waitForPagesArtifact({
        ...base,
        fetcher: async () => {
          denied++;
          return new Response('', { status });
        },
      }),
    );
    assert.equal(denied, 1);
  }
  let missing = 0;
  await assert.rejects(() =>
    waitForPagesArtifact({
      ...base,
      fetcher: async () => {
        missing++;
        return new Response(JSON.stringify({ artifacts: [{ ...item, id: 999 }] }));
      },
    }),
  );
  assert.equal(missing, 6);
  const body = JSON.stringify({ fixture: 'validated snapshot' }),
    digest = crypto.createHash('sha256').update(body).digest('hex');
  let reads = 0;
  const delivered = await verifyPublishedFiles({
    hashes: { 'discovery.json': digest },
    wait: async () => {},
    fetcher: async () => {
      reads++;
      return new Response(reads === 1 ? '{}' : body, {
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      });
    },
  });
  assert.equal(delivered.attempts, 2);
  console.log(
    JSON.stringify({
      pagesDeliverySelfTest: true,
      externalRequests: 0,
      delayedArtifact: true,
      identityMismatchRejected: true,
      authStops: true,
      stalePublicFileRejected: true,
    }),
  );
}
