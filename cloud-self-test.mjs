// Runs the actual release bundle in isolated workspaces. Every fetch is intercepted.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { testPagesDelivery } from './pages-delivery-self-test.mjs';

const release = path.dirname(fileURLToPath(import.meta.url));
const read = async (name) =>
  JSON.parse(gunzipSync(await fs.readFile(path.join(release, name))).toString('utf8'));
const seed = await read('seed.json.gz');
const fixtureMonth = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
  .format(new Date())
  .slice(0, 7);
// No production state, network, or live ranking in this test. The ranks and
// dates below exist only in the disposable test directories.
function offlineState() {
  const checkedAt = '2026-01-01T00:00:00.000Z';
  const sourceUrl = 'https://www.tjmedia.com/chart/top100';
  const evidenceFile = 'offline-chart.json';
  const numbers = Array.from({ length: 107 }, (_, i) => 6101 + i).filter(
    (n) => ![6109, 6110, 6112, 6118, 6119, 6135, 6154, 6165].includes(n),
  );
  const catalog = new Map(
    seed['data/catalog.json'].songs.map((s) => [s.registrations.tj.number, s]),
  );
  const songs = numbers.map((n) => {
    const song = structuredClone(catalog.get(String(n)));
    assert.ok(song, 'Missing offline catalogue identity ' + n);
    return song;
  });
  // Reproduce the 2026-12-16 state: the full cast arrived without aliases.
  const original = "うさぎラップ (リズム感のある者たちver.)('映画ちいかわ 人魚の島のひみつ' OST)";
  const cast = 'うさぎ(CV:小澤亜李),モモンガ(CV:井口裕香),人魚(CV:大木咲絵子),人魚(CV:七瀬彩夏)';
  songs.splice(13, 0, {
    id: 'tj-90264',
    workId: 'tj-record-90264',
    artistId: 'offline-cast',
    titleOriginal: original,
    artistOriginal: cast,
    titleKo: original,
    artistKo: cast,
    version: '공식 등록곡',
    aliases: [],
    localization: { title: 'pending', artist: 'pending' },
    registrations: { tj: { status: 'registered', number: '90264' } },
  });
  const entries = songs.map((song, index) => {
    Object.assign(song.registrations.tj, {
      sourceUrl,
      checkedAt,
      evidenceFile,
      sourceTitle: song.titleOriginal,
      sourceArtist: song.artistOriginal,
    });
    return { rank: index + 1, song };
  });
  const rows = entries.map(({ rank, song }) => ({
    rank,
    number: song.registrations.tj.number,
    title: song.titleOriginal,
    artist: song.artistOriginal,
  }));
  const day = fixtureMonth + '-01';
  const monthlySong = structuredClone(songs[0]);
  const monthlyUrl = 'https://www.tjmedia.com/song/recent_song';
  Object.assign(monthlySong.registrations.tj, {
    sourceUrl: monthlyUrl,
    evidenceFile: 'offline-monthly.json',
  });
  const monthlyRows = [{ ...rows[0], addedOn: day }];
  const feed = {
    schemaVersion: 1,
    updatedAt: checkedAt,
    lastAttemptAt: checkedAt,
    archive: [],
    schedule: { timezone: 'Asia/Seoul', hours: [6, 10, 14, 18, 22] },
    errors: [],
    top100: { checkedAt, startDate: day, endDate: day, sourceUrl, entries },
    monthly: {
      checkedAt,
      month: fixtureMonth,
      sourceUrl: monthlyUrl,
      totalFetched: 1,
      unclassifiedCount: 0,
      entries: [{ song: monthlySong, addedOn: day }],
    },
  };
  return {
    'public/discovery.json': feed,
    'data/discovery/snapshot.json': structuredClone(feed),
    'data/discovery/classification.json': {},
    'data/evidence/offline-chart.json': { company: 'tj', url: sourceUrl, checkedAt, rows },
    'data/discovery/history/offline-chart.json': { sourceUrl, checkedAt, rows },
    'data/evidence/offline-monthly.json': {
      company: 'tj',
      url: monthlyUrl,
      checkedAt,
      rows: monthlyRows,
    },
    'data/discovery/history/offline-monthly.json': {
      sourceUrl: monthlyUrl,
      checkedAt,
      rows: monthlyRows,
    },
  };
}
const state = offlineState(),
  before = state['public/discovery.json'];
const manifest = JSON.parse(await fs.readFile(path.join(release, 'cloud-build.json'), 'utf8'));
for (const output of manifest.outputs) {
  const hash = crypto
    .createHash('sha256')
    .update(await fs.readFile(path.join(release, output.file)))
    .digest('hex');
  assert.equal(hash, output.sha256, `Build mismatch: ${output.file}`);
}
assert.equal(
  Object.hasOwn(seed, 'data/title-meanings.ko.json'),
  false,
  'Retired dictionary must not ship in seed',
);
assert.ok(
  seed['data/catalog.json'].songs.every((song) => !song.titleMeaningKo),
  'Seed must use approved title policy',
);
await testPagesDelivery();

const preload = String.raw`
import fs from 'node:fs';
const rows=JSON.parse(fs.readFileSync('fixture.json','utf8'));const calls=[];
const originalTimeout=globalThis.setTimeout;
globalThis.setTimeout=(fn,ms,...args)=>originalTimeout(fn,ms<=5000?0:ms,...args);
process.on('exit',()=>fs.writeFileSync('fixture-calls.json',JSON.stringify(calls)));
globalThis.fetch=async(input,options={})=>{
 const u=new URL(String(input));calls.push({origin:u.origin,path:u.pathname,method:options.method??'GET'});
 if(u.origin==='https://tracert7.github.io'&&u.pathname==='/utanumber-data/discovery.json')return new Response(fs.readFileSync('public/discovery.json','utf8'),{headers:{'content-type':'application/json','access-control-allow-origin':'*'}});
 if(u.origin==='https://tracert7.github.io'&&u.pathname==='/utanumber-data/title-research.json')return new Response(fs.readFileSync('public/title-research.json','utf8'),{headers:{'content-type':'application/json','access-control-allow-origin':'*'}});
 if(u.hostname.endsWith('.tistory.com')){
  if(u.pathname==='/robots.txt')return new Response('User-agent: *\nDisallow: /search/\nAllow: /\n');
  if(rows.mode==='partial-title')return new Response('<rss><channel></channel></rss>');
  // A real formerly-pending TJ identity, replayed only inside this isolated test.
  if(u.hostname==='j-pop-playlist.tistory.com'&&u.pathname==='/341')return new Response('<div class="contents_style"><blockquote>마르시<br>マルシィ</blockquote><table><tr><td>곡명</td><td>가수명</td></tr><tr><td>アリカ<br>있는 곳</td><td>マルシィ<br>마르시</td></tr></table></div>');
  return new Response('<rss><channel></channel></rss>');
 }
 if(u.origin!=='https://www.tjmedia.com')throw Error('Unexpected fixture origin');
 if(rows.mode==='blocked')return new Response('',{status:403});
 if(u.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /\n');
 if(u.pathname==='/chart/top100')return new Response('<html></html>',{headers:{'set-cookie':'CSRF_TOKEN=offline-fixture; Path=/; Secure'}});
 const body=new URLSearchParams(String(options.body??''));
 let items;
 if(u.pathname==='/legacy/api/topAndHot100'){
  if(body.get('strType')!=='3'||body.get('chartType')!=='TOP')throw Error('Wrong JPOP chart conditions');items=rows.chart;
 }else if(u.pathname==='/legacy/api/newSongOfMonth')items=rows.monthly;
 else throw Error('Unexpected fixture request '+u.pathname);
 return new Response(JSON.stringify({resultCode:'99',resultData:{itemsTotalCount:items.length,items}}),{headers:{'content-type':'application/json'}});
};
`;
const notes = [];
for (const mode of [
  'normal',
  'zero-monthly',
  'title-research',
  'partial-title',
  'credit-drift',
  'incomplete-chart',
  'monthly-failure',
  'blocked',
]) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'utanumber-cloud-fixture-'));
  try {
    const input = structuredClone(seed),
      saved = structuredClone(state);
    saved['data/discovery/request-state.json'] = { lastAt: 0, blocked: false };
    saved['data/discovery/title-research-state.json'] = {
      schemaVersion: 1,
      entries: [],
      queue: {},
      sources: {},
      cache: {},
    };
    // A controlled real identity in offline fixtures, never derived from the
    // changing monthly list or required to remain on the live TOP100.
    const researchSong = {
      id: 'fixture-research-90216',
      workId: 'fixture-work-90216',
      artistId: 'fixture-artist-marcy',
      titleKo: 'アリカ',
      artistKo: '마르시',
      titleOriginal: 'アリカ',
      artistOriginal: 'マルシィ',
      version: '공식 등록곡',
      aliases: [],
      localization: { title: 'pending', artist: 'reviewed' },
      registrations: {
        tj: {
          status: 'registered',
          number: '90216',
          sourceTitle: 'アリカ',
          sourceArtist: 'マルシィ',
          sourceUrl: 'https://www.tjmedia.com/chart/top100',
          checkedAt: before.top100.checkedAt,
          evidenceFile: 'offline-research-90216.json',
        },
      },
    };
    if (mode === 'zero-monthly')
      for (const name of ['public/discovery.json', 'data/discovery/snapshot.json'])
        saved[name].monthly = {
          ...saved[name].monthly,
          month: fixtureMonth,
          totalFetched: 0,
          unclassifiedCount: 0,
          entries: [],
        };
    if (mode === 'title-research' || mode === 'partial-title') {
      input['data/catalog.json'].songs = input['data/catalog.json'].songs.filter(
        (s) => s.registrations.tj.number !== '90216',
      );
      saved['data/evidence/offline-research-90216.json'] = {
        company: 'tj',
        query: 'offline fixture only',
        url: researchSong.registrations.tj.sourceUrl,
        checkedAt: researchSong.registrations.tj.checkedAt,
        httpStatus: 200,
        scope: 'Offline intercepted fixture',
        rows: [{ number: '90216', title: 'アリカ', artist: 'マルシィ' }],
      };
      for (const name of ['public/discovery.json', 'data/discovery/snapshot.json']) {
        const feed = saved[name];
        for (const s of [
          ...feed.archive,
          ...feed.monthly.entries.map((e) => e.song),
          ...feed.top100.entries.map((e) => e.song),
        ])
          if (s.registrations.tj.number === '90216') {
            // Alter only the internal ID in this isolated fixture so the compiled static
            // dictionary cannot solve it. The real title/artist/TJ number are retained.
            s.id = 'fixture-research-90216';
            s.titleKo = s.titleOriginal;
            s.aliases = [];
            s.localization.title = 'pending';
          }
        feed.archive = feed.archive.filter((s) => s.registrations.tj.number !== '90216');
        feed.archive.push(structuredClone(researchSong));
      }
    }
    const chart = before.top100.entries.map((e) => ({
      pro: e.song.registrations.tj.number,
      indexTitle: e.song.titleOriginal,
      indexSong: e.song.artistOriginal,
      rank: e.rank,
    }));
    const monthly = before.monthly.entries.map((e) => ({
      pro: e.song.registrations.tj.number,
      indexTitle: e.song.titleOriginal,
      indexSong: e.song.artistOriginal,
      publishdate: fixtureMonth + '-01',
    }));
    const numbers = new Set(monthly.map((row) => row.pro));
    const extra = chart.find((row) => !numbers.has(row.pro));
    if (extra) monthly.push({ ...extra, publishdate: fixtureMonth + '-01' });
    if (mode === 'incomplete-chart') chart.pop();
    if (mode === 'credit-drift') {
      // Reproduce a batch of noisy TJ metadata without changing any recordings.
      for (const row of chart.slice(0, 60)) {
        row.indexTitle = '\u200b' + row.indexTitle + '\ufe0f';
        row.indexSong = '\ufeff' + row.indexSong + '\ufe0e';
      }
    }
    if (mode === 'partial-title') {
      chart[2] = { pro: '90216', indexTitle: 'アリカ', indexSong: 'マルシィ', rank: 3 };
    }
    if (mode === 'title-research') {
      // This case tests exact-title research and persistence, not the live
      // queue's scheduling. Other pending monthly songs can spend the normal
      // 6-song/16-request budgets before a fixture appended at the end.
      // Keep the production budgets unchanged and isolate its input instead.
      monthly.splice(0, monthly.length, {
        pro: '90216',
        indexTitle: 'アリカ',
        indexSong: 'マルシィ',
        publishdate: fixtureMonth + '-01',
      });
    }
    // The old cloud code would inject this incompatible object. It must be ignored.
    const normalize = (s) =>
      s
        .normalize('NFKC')
        .toLocaleLowerCase('en-US')
        .replace(/[\p{Z}\s\p{P}]/gu, '');
    input['data/title-meanings.ko.json'] = Object.fromEntries(
      [...chart, ...monthly].map((row) => [
        normalize(row.indexTitle.replace(/\([^)]*\)|（[^）]*）/g, '')),
        {
          source: row.indexTitle,
          text: 'retired fixture meaning',
          kind: 'editorial-literal',
          reviewer: 'offline-fixture',
        },
      ]),
    );
    const fixture = {
      mode,
      chart,
      monthly:
        mode === 'zero-monthly'
          ? []
          : mode === 'monthly-failure'
            ? [{ ...monthly[0], publishdate: 'invalid' }]
            : monthly,
    };
    await fs.writeFile(
      path.join(root, 'seed.json.gz'),
      gzipSync(Buffer.from(JSON.stringify(input))),
    );
    await fs.writeFile(
      path.join(root, 'state.json.gz'),
      gzipSync(Buffer.from(JSON.stringify(saved))),
    );
    await fs.writeFile(path.join(root, 'fixture.json'), JSON.stringify(fixture));
    await fs.writeFile(path.join(root, 'preload.mjs'), preload);
    const run = (name) =>
      spawnSync(
        process.execPath,
        ['--import', pathToFileURL(path.join(root, 'preload.mjs')).href, path.join(release, name)],
        {
          cwd: root,
          encoding: 'utf8',
          timeout: 60000,
          maxBuffer: 2 * 1024 * 1024,
          env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
        },
      );
    const refreshed = run('refresh.mjs');
    assert.ifError(refreshed.error);
    await fs
      .access(path.join(root, 'public/discovery.json'))
      .catch(() =>
        assert.fail(`Bundle did not restore state: ${refreshed.stdout}${refreshed.stderr}`),
      );
    const feed = JSON.parse(await fs.readFile(path.join(root, 'public/discovery.json'), 'utf8'));
    const calls = JSON.parse(await fs.readFile(path.join(root, 'fixture-calls.json'), 'utf8'));
    assert.equal(feed.top100.entries.length, 100);
    if (
      ['normal', 'zero-monthly', 'title-research', 'partial-title', 'credit-drift'].includes(mode)
    ) {
      assert.equal(refreshed.status, 0, refreshed.stdout + refreshed.stderr);
      assert.equal(feed.errors.length, 0);
      assert.equal(feed.monthly.entries.length, mode === 'zero-monthly' ? 0 : monthly.length);
      assert.ok(Date.parse(feed.monthly.checkedAt) > Date.parse(before.monthly.checkedAt));
      assert.ok(Date.parse(feed.top100.checkedAt) >= Date.parse(before.top100.checkedAt));
      assert.deepEqual(feed.schedule.hours, [6, 10, 14, 18, 22]);
      const songs = [
        ...feed.archive,
        ...feed.monthly.entries.map((e) => e.song),
        ...feed.top100.entries.map((e) => e.song),
      ];
      assert.ok(songs.every((song) => !song.titleMeaningKo));
      assert.ok(!JSON.stringify(feed).includes('retired fixture meaning'));
      for (const entry of [...feed.monthly.entries, ...feed.top100.entries]) {
        const registration = entry.song.registrations.tj;
        const evidence = JSON.parse(
          await fs.readFile(path.join(root, 'data/evidence', registration.evidenceFile), 'utf8'),
        );
        assert.ok(
          evidence.rows.some(
            (row) =>
              row.number === registration.number &&
              row.title === registration.sourceTitle &&
              row.artist === registration.sourceArtist,
          ),
        );
      }
      const monitored = run('monitor.mjs');
      assert.ifError(monitored.error);
      assert.equal(monitored.status, 0, monitored.stdout + monitored.stderr);
      const health = JSON.parse(
        await fs.readFile(path.join(root, '.health/cloud-health.json'), 'utf8'),
      );
      assert.equal(health.healthy, true);
      const group = feed.top100.entries[13].song;
      assert.equal(group.registrations.tj.number, '90264');
      assert.equal(group.titleKo, '우사기 랩 (리듬감 있는 자들 ver.)');
      assert.ok(
        group.aliases.some(
          (a) => a.field === 'title' && a.kind === 'reviewed' && a.text === '우사기 랩',
        ),
      );
      assert.equal(group.registrations.tj.sourceArtist, chart[13].indexSong);
      if (mode === 'partial-title') {
        assert.deepEqual(health.missingChartTitles, [{ rank: 3, number: '90216' }]);
        assert.deepEqual(health.warnings, ['missing-top100-korean']);
        const persisted = JSON.parse(
          gunzipSync(await fs.readFile(path.join(root, 'state.json.gz'))).toString('utf8'),
        );
        const pending = persisted['public/title-research.json'].chartPending;
        assert.equal(pending.length, 1);
        assert.equal(pending[0].number, '90216');
        assert.equal(pending[0].rank, 3);
        assert.equal(pending[0].status, 'not-found');
        const repeated = run('refresh.mjs');
        assert.equal(repeated.status, 0, repeated.stdout + repeated.stderr);
        const later = JSON.parse(
          await fs.readFile(path.join(root, 'public/title-research.json'), 'utf8'),
        );
        assert.deepEqual(later.chartPending, pending);
        assert.equal(run('monitor.mjs').status, 0);
      } else assert.deepEqual(health.missingChartTitles, []);
      if (mode === 'credit-drift') {
        // An unknown performer must never inherit a group title. Warn with
        // the number and reason, then recover if the approved cast returns.
        const updateCast = async (credit) => {
          fixture.chart[13].indexSong = credit;
          await fs.writeFile(path.join(root, 'fixture.json'), JSON.stringify(fixture));
          for (const file of ['refresh.mjs', 'monitor.mjs']) {
            const result = run(file);
            assert.ifError(result.error);
            assert.equal(result.status, 0, result.stdout + result.stderr);
          }
          return {
            report: JSON.parse(
              await fs.readFile(path.join(root, '.health/cloud-health.json'), 'utf8'),
            ),
            current: JSON.parse(await fs.readFile(path.join(root, 'public/discovery.json'), 'utf8'))
              .top100.entries[13].song,
          };
        };
        const unknown = await updateCast('別の歌手');
        assert.deepEqual(unknown.report.missingChartTitles, [{ number: '90264', rank: 14 }]);
        assert.deepEqual(unknown.report.titleResearch.lostReviews, [
          { number: '90264', cause: 'artist-changed' },
        ]);
        assert.ok(unknown.report.warnings.includes('lost-reviewed-korean'));
        assert.equal(unknown.current.artistOriginal, '別の歌手');
        assert.ok(!unknown.current.aliases.some((a) => a.text.includes('우사기 랩')));
        const restored = await updateCast('うさぎ(CV:小澤亜李),モモンガ(CV:井口裕香) 他2名');
        assert.equal(restored.current.titleKo, group.titleKo);
        assert.deepEqual(restored.report.warnings, []);
        assert.equal(restored.current.aliases.filter((a) => a.text === '우사기 랩').length, 1);
      }
      if (mode === 'title-research') {
        const entry = feed.monthly.entries.find((e) => e.song.id === 'fixture-research-90216');
        assert.ok(
          entry,
          'Controlled title-research fixture must remain in the test monthly response',
        );
        const song = entry.song;
        assert.equal(song.titleKo, '있는 곳');
        assert.equal(song.registrations.tj.number, '90216');
        assert.equal(
          song.aliases.find((a) => a.field === 'title' && a.kind === 'reviewed').text,
          '있는 곳',
        );
        const registry = JSON.parse(
          await fs.readFile(path.join(root, 'data/discovery/title-research-state.json'), 'utf8'),
        );
        const attempted = Object.values(registry.queue).find((q) => q.songId === song.id);
        assert.equal(attempted?.attempts, 1, 'The controlled song must actually be processed');
        assert.equal(attempted?.status, 'resolved');
        assert.equal(
          calls.filter(
            (c) => c.origin === 'https://j-pop-playlist.tistory.com' && c.path === '/341',
          ).length,
          1,
          'The source fixture must be fetched exactly once before its review is accepted',
        );
        assert.equal(
          registry.entries.find((e) => e.songId === song.id).verification.method,
          'exact-original-artist-version',
        );
        const second = run('refresh.mjs');
        assert.ifError(second.error);
        assert.equal(second.status, 0, second.stdout + second.stderr);
        const replay = JSON.parse(await fs.readFile(path.join(root, 'fixture-calls.json'), 'utf8'));
        assert.ok(
          !replay.some(
            (c) => c.origin === 'https://j-pop-playlist.tistory.com' && c.path === '/341',
          ),
          'Resolved source must not refetch on restart',
        );
        const persisted = JSON.parse(
          gunzipSync(await fs.readFile(path.join(root, 'state.json.gz'))).toString('utf8'),
        );
        assert.equal(
          persisted['data/discovery/title-research-state.json'].entries.filter(
            (e) => e.songId === song.id,
          ).length,
          1,
        );
        assert.equal(
          persisted['public/discovery.json'].monthly.entries.find((e) => e.song.id === song.id).song
            .titleKo,
          '있는 곳',
        );
      }
      notes.push({
        case: mode,
        monthly: feed.monthly.entries.length,
        top100: 100,
        monitorHealthy: health.healthy,
      });
    } else {
      assert.equal(refreshed.status, 1, refreshed.stdout + refreshed.stderr);
      if (mode === 'incomplete-chart') {
        assert.deepEqual(
          feed.top100,
          before.top100,
          '99 ranks must not replace the last complete chart',
        );
        assert.ok(
          feed.errors.some((e) => e.part === 'top100' && e.message.includes('Incomplete TOP100')),
        );
        assert.equal(feed.monthly.entries.length, monthly.length);
        assert.ok(Date.parse(feed.monthly.checkedAt) > Date.parse(before.monthly.checkedAt));
      } else {
        assert.deepEqual(
          feed.monthly,
          before.monthly,
          'Failed list must keep verified numbers/dates/timestamp',
        );
        if (mode === 'monthly-failure')
          assert.ok(Date.parse(feed.top100.checkedAt) > Date.parse(before.top100.checkedAt));
      }
      assert.ok(feed.errors.length);
      const monitored = run('monitor.mjs');
      assert.equal(monitored.status, 1, 'Failure must still alert');
      if (mode === 'blocked') {
        assert.equal(
          calls.filter((c) => c.origin === 'https://www.tjmedia.com').length,
          1,
          '403 must never retry',
        );
        const persisted = JSON.parse(
          gunzipSync(await fs.readFile(path.join(root, 'state.json.gz'))).toString('utf8'),
        );
        assert.equal(
          persisted['data/discovery/request-state.json'].blocked.status,
          403,
          refreshed.stdout + refreshed.stderr,
        );
        assert.equal(persisted['data/discovery/request-state.json'].blocked.path, '/robots.txt');
        const second = run('refresh.mjs');
        assert.equal(second.status, 1);
        const later = JSON.parse(await fs.readFile(path.join(root, 'fixture-calls.json'), 'utf8'));
        assert.equal(later.length, 0, 'A recorded block must stop before any request');
      }
      notes.push({
        case: mode,
        preserved: mode === 'blocked' ? 'both' : mode === 'incomplete-chart' ? 'top100' : 'monthly',
        monitorRejected: true,
        requests: calls.length,
      });
    }
  } finally {
    const resolved = path.resolve(root);
    assert.ok(resolved.startsWith(path.join(os.tmpdir(), 'utanumber-cloud-fixture-')));
    await fs.rm(resolved, { recursive: true, force: true });
  }
}
console.log(JSON.stringify({ cloudSelfTest: true, externalRequests: 0, checks: notes }));
