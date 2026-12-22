import assert from "node:assert/strict";
import { HolidayType } from "@prisma/client";
import { compareHolidayDates, googleFallback, parseGoogleHolidayCalendar } from "./holiday-calendar";

const ics = `BEGIN:VEVENT\nDTSTART;VALUE=DATE:20250331\nSUMMARY:Hari Idul Fitri\nDESCRIPTION:Hari libur nasional\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20250402\nSUMMARY:Cuti Bersama Idul Fitri\nDESCRIPTION:Hari libur nasional\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20250818\nSUMMARY:Hari Kemerdekaan observed\nDESCRIPTION:Hari libur nasional\nEND:VEVENT`;
const calendar = parseGoogleHolidayCalendar(ics, 2025);
assert.equal(calendar.length, 2);
assert.equal(calendar[1].type, HolidayType.CUTI_BERSAMA);
assert.deepEqual(compareHolidayDates(calendar, calendar), { missing: [], extra: [] });
assert.equal(compareHolidayDates(calendar.slice(0, 1), calendar).missing.length, 1);

assert.deepEqual(googleFallback(calendar), calendar);
assert.throws(() => googleFallback([], new Error("scrape failed")));
