import { HolidayType } from "@prisma/client";

export type CalendarHoliday = { date: string; name: string; type: HolidayType };

export function parseGoogleHolidayCalendar(ics: string, year: number): CalendarHoliday[] {
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  return unfolded.split("BEGIN:VEVENT").slice(1).flatMap((event) => {
    const date = event.match(/DTSTART(?:;[^:]*)?:(\d{4})(\d{2})(\d{2})/)?.slice(1).join("-");
    const name = event.match(/^SUMMARY:(.*)$/m)?.[1];
    const description = event.match(/^DESCRIPTION:(.*)$/m)?.[1] ?? "";
    if (!date || Number(date.slice(0, 4)) !== year || !name || /observed|perayaan|observance/i.test(`${name} ${description}`)) return [];
    return [{ date, name, type: /cuti bersama/i.test(name) ? HolidayType.CUTI_BERSAMA : HolidayType.PUBLIC_HOLIDAY }];
  });
}

export function compareHolidayDates(scraped: CalendarHoliday[], calendar: CalendarHoliday[]) {
  const key = (holiday: CalendarHoliday) => `${holiday.date}:${holiday.type}:${holiday.name}`;
  const scrapedKeys = new Set(scraped.map(key));
  const calendarKeys = new Set(calendar.map(key));
  return {
    missing: calendar.filter((holiday) => !scrapedKeys.has(key(holiday))),
    extra: scraped.filter((holiday) => !calendarKeys.has(key(holiday))),
  };
}

export function preferGoogleCalendar(scraped: CalendarHoliday[], calendar: CalendarHoliday[]): CalendarHoliday[] {
  const byDate = new Map(scraped.map((holiday) => [holiday.date, holiday]));
  for (const holiday of calendar) byDate.set(holiday.date, holiday);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function googleFallback(calendar: CalendarHoliday[], scrapeError?: unknown): CalendarHoliday[] {
  if (scrapeError && !calendar.length) throw scrapeError;
  return calendar;
}
