import assert from "node:assert/strict";
import { HolidayType } from "@prisma/client";
import { readFileSync } from "node:fs";
import { compareHolidayDates, googleFallback, parseGoogleHolidayCalendar, preferGoogleCalendar } from "./holiday-calendar";

const ics = `BEGIN:VEVENT\nDTSTART;VALUE=DATE:20250331\nSUMMARY:Hari Idul Fitri\nDESCRIPTION:Hari libur nasional\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20250402\nSUMMARY:Cuti Bersama Idul Fitri\nDESCRIPTION:Hari libur nasional\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20250818\nSUMMARY:Hari Kemerdekaan observed\nDESCRIPTION:Hari libur nasional\nEND:VEVENT`;
const calendar = parseGoogleHolidayCalendar(ics, 2025);
assert.equal(calendar.length, 2);
assert.equal(calendar[1].type, HolidayType.CUTI_BERSAMA);
assert.deepEqual(compareHolidayDates(calendar, calendar), { missing: [], extra: [] });
assert.equal(compareHolidayDates(calendar.slice(0, 1), calendar).missing.length, 1);

assert.deepEqual(googleFallback(calendar), calendar);
assert.throws(() => googleFallback([], new Error("scrape failed")));
assert.deepEqual(preferGoogleCalendar(calendar, [calendar[0]]), calendar);
for (const [year, publicCount, leaveCount] of [[2025, 17, 11], [2026, 17, 8], [2027, 18, 8]]) {
  const records = JSON.parse(readFileSync(`src/data/skb/${year}.json`, "utf8")) as typeof calendar;
  assert.equal(records.filter((h) => h.type === HolidayType.PUBLIC_HOLIDAY).length, publicCount);
  assert.equal(records.filter((h) => h.type === HolidayType.CUTI_BERSAMA).length, leaveCount);
}
