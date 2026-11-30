// deploy/refresh-slot-entry.ts
import fs from "node:fs/promises";
import { gunzipSync } from "node:zlib";

// scripts/lib/schedule-recovery.ts
var HOURS = [6, 10, 14, 18, 22];
function slots(now2) {
  const day = new Date(now2 + 9 * 36e5).toISOString().slice(0, 10);
  return HOURS.map((hour) => ({
    key: `${day}-${hour}`,
    start: Date.parse(`${day}T${String(hour).padStart(2, "0")}:17:00+09:00`)
  }));
}
function activeSlot(now2) {
  return slots(now2).filter((s) => s.start <= now2).at(-1) ?? slots(now2 - 864e5).at(-1);
}

// deploy/refresh-slot-entry.ts
var now = Date.now();
var current = activeSlot(now);
var state = JSON.parse(
  gunzipSync(await fs.readFile("state.json.gz"), { maxOutputLength: 64 * 1024 * 1024 }).toString(
    "utf8"
  )
);
var feed = state["public/discovery.json"];
var automatic = process.env.GITHUB_EVENT_NAME === "schedule" || !!process.env.RECOVERY_SLOT;
var fresh = current && Date.parse(feed?.monthly?.checkedAt) >= current.start && Date.parse(feed?.top100?.checkedAt) >= current.start && !feed.errors?.length;
var expiredRecovery = process.env.RECOVERY_SLOT && process.env.RECOVERY_SLOT !== current?.key;
var skip = automatic && (fresh || expiredRecovery);
if (process.env.GITHUB_OUTPUT)
  await fs.appendFile(process.env.GITHUB_OUTPUT, `skip_collection=${!!skip}
`);
console.log(
  JSON.stringify({
    slot: current?.key,
    skipCollection: !!skip,
    reason: expiredRecovery ? "recovery-window-expired" : fresh ? "both-lists-already-verified" : "collection-due"
  })
);
