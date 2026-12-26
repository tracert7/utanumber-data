// deploy/refresh-slot-entry.ts
import fs from "node:fs/promises";
import { gunzipSync } from "node:zlib";

// scripts/lib/schedule-recovery.ts
var HOURS = [6, 10, 14, 18, 22];
var RECOVERY_GRACE_MS = 20 * 6e4;
function slots(now) {
  const day = new Date(now + 9 * 36e5).toISOString().slice(0, 10);
  return HOURS.map((hour) => ({
    key: `${day}-${hour}`,
    start: Date.parse(`${day}T${String(hour).padStart(2, "0")}:17:00+09:00`)
  }));
}
function activeSlot(now) {
  return slots(now).filter((s) => s.start <= now).at(-1) ?? slots(now - 864e5).at(-1);
}
function planCollection(now, feed, event, recoverySlot) {
  const current = activeSlot(now);
  const complete = !!feed && feed.errors.length === 0 && Date.parse(feed.monthly?.checkedAt ?? "") >= current.start && Date.parse(feed.top100?.checkedAt ?? "") >= current.start;
  const automatic = event === "schedule" || event === "push" || !!recoverySlot;
  const expired = !!recoverySlot && recoverySlot !== current.key;
  const skipCollection = expired || automatic && complete;
  const reason = expired ? "recovery-window-expired" : skipCollection ? "both-lists-already-verified" : "collection-due";
  return { slot: current.key, skipCollection, reason };
}

// deploy/refresh-slot-entry.ts
var state = JSON.parse(
  gunzipSync(await fs.readFile("state.json.gz"), { maxOutputLength: 64 * 1024 * 1024 }).toString(
    "utf8"
  )
);
var plan = planCollection(
  Date.now(),
  state["public/discovery.json"],
  process.env.GITHUB_EVENT_NAME,
  process.env.RECOVERY_SLOT
);
if (process.env.GITHUB_OUTPUT)
  await fs.appendFile(process.env.GITHUB_OUTPUT, `skip_collection=${plan.skipCollection}
`);
console.log(JSON.stringify(plan));
