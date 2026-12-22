import { HolidayType } from "@prisma/client";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import axios from "axios";
import * as cheerio from "cheerio";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { toUtcDate } from "../utils/date";
import { HttpError } from "../utils/http-error";
import { compareHolidayDates, googleFallback, parseGoogleHolidayCalendar, preferGoogleCalendar } from "../utils/holiday-calendar";

export type ScrapedHoliday = {
  date: string;
  name: string;
  type: HolidayType;
};

export type ScrapeResult = {
  year: number;
  sourceUrl: string;
  scrapedCount: number;
  upsertedCount: number;
  holidays: ScrapedHoliday[];
};

function readSkb(year: number): ScrapedHoliday[] | undefined {
  const file = join(__dirname, "../data/skb", `${year}.json`);
  if (!existsSync(file)) return undefined;
  const holidays = JSON.parse(readFileSync(file, "utf8")) as ScrapedHoliday[];
  return holidays;
}

async function reconcileGoogleCalendar(year: number, holidays: ScrapedHoliday[]): Promise<ScrapedHoliday[]> {
  const url = "https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics";
  try {
    const { data } = await axios.get<string>(url, { timeout: 10000, responseType: "text" });
    const calendar = parseGoogleHolidayCalendar(String(data), year);
    if (!calendar.length) {
      logger.warn({ year }, "Google Calendar has no holiday data for year; skipping comparison");
      return holidays;
    }
    const differences = compareHolidayDates(holidays, calendar);
    if (differences.extra.length) logger.warn({ year, datesOnlyInScrape: differences.extra }, "Scraped holidays are absent from Google Calendar");
    return preferGoogleCalendar(holidays, calendar);
  } catch (error) {
    logger.warn({ year, error }, "Google Calendar unavailable; skipping holiday comparison");
    return holidays;
  }
}

async function fetchGoogleCalendar(year: number): Promise<ScrapedHoliday[]> {
  try {
    const url = "https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics";
    const { data } = await axios.get<string>(url, { timeout: 10000, responseType: "text" });
    return parseGoogleHolidayCalendar(String(data), year);
  } catch (error) {
    logger.warn({ year, error }, "Google Calendar unavailable for scrape fallback");
    return [];
  }
}

type SourceDocument = {
  url: string;
  html: string;
};

type ProviderResult = {
  sourceUrl: string;
  holidays: ScrapedHoliday[];
};

type FetchHtmlOptions = {
  timeoutMs?: number;
  unavailableOrigins?: Set<string>;
  warnOnFailure?: boolean;
};

const MONTHS: Record<string, number> = {
  januari: 1,
  februari: 2,
  maret: 3,
  april: 4,
  mei: 5,
  juni: 6,
  juli: 7,
  agustus: 8,
  september: 9,
  oktober: 10,
  november: 11,
  desember: 12,
};

const WEEKDAYS =
  /\b(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|ahad)\b/gi;

const OFFICIAL_BASE_URLS = [
  "https://www.kemenkopmk.go.id",
  "https://kemenkopmk.go.id",
  "https://www2.kemenkopmk.go.id",
];

const REQUEST_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (compatible; indonesia-holiday-api/1.0; +https://github.com/example/indonesia-holiday-api)",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.7",
  "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.7,en;q=0.6",
};

const SCRAPER_HARD_TIMEOUT_MS = 90_000;
const STRUCTURED_PROVIDER_TIMEOUT_MS = 10_000;
const HTML_PROVIDER_TIMEOUT_MS = 25_000;

function compactText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeName(name: string): string {
  return compactText(name)
    .replace(/^cuti bersama\s+/i, "")
    .replace(/[.。]+$/g, "")
    .trim();
}

function formatDate(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return "";
  }

  return date.toISOString().slice(0, 10);
}

function expandDays(raw: string): number[] {
  const normalized = raw
    .replace(/[–—]/g, "-")
    .replace(/\bdan\b/gi, ",")
    .replace(/\bserta\b/gi, ",");

  const days: number[] = [];
  for (const match of normalized.matchAll(/\d{1,2}(?:\s*-\s*\d{1,2})?/g)) {
    const [start, end] = match[0]
      .split("-")
      .map((value) => Number(value.trim()));
    if (end && end >= start) {
      for (let day = start; day <= end; day += 1) {
        days.push(day);
      }
    } else {
      days.push(start);
    }
  }

  return [...new Set(days)].filter((day) => day >= 1 && day <= 31);
}

function extractDateParts(line: string, year: number): string[] {
  const dates: string[] = [];
  const monthPattern = new RegExp(
    `\\b(${Object.keys(MONTHS).join("|")})\\b`,
    "gi",
  );

  for (const match of line.matchAll(monthPattern)) {
    const monthName = match[1].toLowerCase();
    const month = MONTHS[monthName];
    const prefix = line.slice(0, match.index).replace(/^\s*\d+\.\s*/, "");
    const cleanedPrefix = prefix
      .replace(WEEKDAYS, "")
      .replace(/\btanggal\b/gi, "")
      .replace(/\bke\b/gi, "")
      .trim();

    for (const day of expandDays(cleanedPrefix)) {
      const date = formatDate(year, month, day);
      if (date) dates.push(date);
    }
  }

  return [...new Set(dates)];
}

function extractName(line: string): string {
  const withoutNumbering = line.replace(/^\s*\d+\.\s*/, "");
  const separatorMatch = withoutNumbering.match(/\s[-:]\s*(.+)$/);
  if (separatorMatch?.[1]) {
    return normalizeName(separatorMatch[1]);
  }

  const afterColon = withoutNumbering.split(":").at(-1);
  if (afterColon && afterColon !== withoutNumbering) {
    return normalizeName(afterColon);
  }

  return normalizeName(
    withoutNumbering
      .replace(WEEKDAYS, "")
      .replace(
        new RegExp(
          `\\b\\d{1,2}(?:\\s*(?:,|-|dan|serta)\\s*\\d{1,2})*\\s*(${Object.keys(MONTHS).join("|")})\\b`,
          "gi",
        ),
        "",
      )
      .replace(/\b\d{4}\b/g, ""),
  );
}

function parseHolidayLine(
  line: string,
  fallbackType: HolidayType,
  year: number,
): ScrapedHoliday[] {
  const normalizedLine = compactText(line);
  if (!normalizedLine || !/\d{1,2}/.test(normalizedLine)) {
    return [];
  }

  const type = /cuti bersama/i.test(normalizedLine)
    ? HolidayType.CUTI_BERSAMA
    : fallbackType;
  const dates = extractDateParts(normalizedLine, year);
  const name = extractName(normalizedLine);

  if (!dates.length || !name) {
    return [];
  }

  return dates.map((date) => ({
    date,
    name,
    type,
  }));
}

function extractLines(html: string): string[] {
  const $ = cheerio.load(html);
  $("script, style, noscript, iframe").remove();

  const lines = new Set<string>();

  function addTextLines(text: string) {
    for (const line of text.split(/\r?\n/)) {
      const compactedLine = compactText(line);
      if (compactedLine) {
        lines.add(compactedLine);
      }
    }
  }

  $("article, main, body")
    .find("h1, h2, h3, h4, p, li, td, th")
    .each((_index, element) => {
      addTextLines($(element).text());
    });

  $("article, main").each((_index, element) => {
    addTextLines($(element).text());
  });

  $("body").each((_index, element) => {
    addTextLines($(element).text());
  });

  return [...lines];
}

export function parseHolidayHtml(html: string, year: number): ScrapedHoliday[] {
  const lines = extractLines(html);
  let currentType: HolidayType = HolidayType.PUBLIC_HOLIDAY;
  const holidays: ScrapedHoliday[] = [];
  const monthPattern = new RegExp(
    `\\b(${Object.keys(MONTHS).join("|")})\\b`,
    "i",
  );

  for (const line of lines) {
    const isSectionHeading = !monthPattern.test(line);

    if (/cuti bersama/i.test(line) && isSectionHeading) {
      currentType = HolidayType.CUTI_BERSAMA;
      continue;
    }

    if (
      /hari libur nasional|libur nasional/i.test(line) &&
      !/cuti bersama/i.test(line) &&
      isSectionHeading
    ) {
      currentType = HolidayType.PUBLIC_HOLIDAY;
      continue;
    }

    holidays.push(...parseHolidayLine(line, currentType, year));
  }

  const deduplicated = new Map<string, ScrapedHoliday>();
  for (const holiday of holidays) {
    deduplicated.set(`${holiday.date}:${holiday.type}`, holiday);
  }

  return deduplicateHolidays([...deduplicated.values()]);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function deduplicateHolidays(holidays: ScrapedHoliday[]): ScrapedHoliday[] {
  const deduplicated = new Map<string, ScrapedHoliday>();
  for (const holiday of holidays) {
    deduplicated.set(`${holiday.date}:${holiday.type}`, holiday);
  }

  return [...deduplicated.values()].sort((a, b) =>
    `${a.date}:${a.type}`.localeCompare(`${b.date}:${b.type}`),
  );
}

function isOfficialKemenkoPmkUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname;
    return (
      hostname === "kemenkopmk.go.id" || hostname.endsWith(".kemenkopmk.go.id")
    );
  } catch {
    return false;
  }
}

function buildDiscoveryUrls(year: number): string[] {
  const query = encodeURIComponent(`libur nasional cuti bersama tahun ${year}`);
  const pathQuery = encodeURIComponent(
    `libur nasional cuti bersama ${year}`,
  ).replace(/%20/g, "+");

  return unique(
    OFFICIAL_BASE_URLS.flatMap((baseUrl) => [
      baseUrl,
      `${baseUrl}/sitemap.xml`,
      `${baseUrl}/sitemap_index.xml`,
      `${baseUrl}/?s=${query}`,
      `${baseUrl}/search?search=${query}`,
      `${baseUrl}/search/node?keys=${query}`,
      `${baseUrl}/search/node/${pathQuery}`,
      `${baseUrl}/index.php/search/node/${pathQuery}`,
    ]),
  );
}

function buildSearchDiscoveryUrls(year: number): string[] {
  const query = encodeURIComponent(
    `site:kemenkopmk.go.id libur nasional cuti bersama tahun ${year}`,
  );

  return [
    `https://s.jina.ai/${query}`,
    `https://duckduckgo.com/html/?q=${query}`,
    `https://www.bing.com/search?q=${query}`,
  ];
}

function range(start: number, end: number): number[] {
  return Array.from(
    { length: end - start + 1 },
    (_value, index) => start + index,
  );
}

function buildGenericArticleCandidates(year: number): string[] {
  const slugs: string[] = [];
  const likelyCounts = [
    [17, 8],
    [17, 10],
    [16, 7],
    [16, 8],
    [15, 4],
    [15, 5],
    [14, 4],
    [14, 5],
  ];

  for (const [publicHolidayCount, cutiBersamaCount] of likelyCounts) {
    slugs.push(
      `pemerintah-tetapkan-${publicHolidayCount}-hari-libur-nasional-dan-${cutiBersamaCount}-cuti-bersama-tahun-${year}`,
      `pemerintah-tetapkan-${publicHolidayCount}-hari-libur-nasional-dan-${cutiBersamaCount}-hari-cuti-bersama-tahun-${year}`,
    );
  }

  slugs.push(
    `pemerintah-tetapkan-hari-libur-nasional-dan-cuti-bersama-tahun-${year}`,
    `skb-3-menteri-libur-nasional-dan-cuti-bersama-tahun-${year}`,
    `index.php/pemerintah-tetapkan-hari-libur-nasional-dan-cuti-bersama-tahun-${year}`,
    `index.php/skb-3-menteri-libur-nasional-dan-cuti-bersama-tahun-${year}`,
  );

  return unique(
    slugs.flatMap((slug) =>
      OFFICIAL_BASE_URLS.map((baseUrl) => `${baseUrl}/${slug}`),
    ),
  );
}

function resolveCandidateUrl(
  href: string,
  sourceUrl: string,
): string | undefined {
  try {
    const url = new URL(href, sourceUrl);

    const redirectParam =
      url.searchParams.get("uddg") ||
      url.searchParams.get("q") ||
      url.searchParams.get("url");

    if (redirectParam && redirectParam.startsWith("http")) {
      return new URL(redirectParam).toString();
    }

    return url.toString();
  } catch {
    return undefined;
  }
}

function extractCandidateUrls(
  html: string,
  sourceUrl: string,
  year: number,
): string[] {
  const $ = cheerio.load(html);
  const candidates: string[] = [];

  $("a[href]").each((_index, element) => {
    const href = $(element).attr("href");
    if (!href) {
      return;
    }

    const label = compactText(`${$(element).text()} ${href}`).toLowerCase();
    if (
      !label.includes(String(year)) ||
      !label.includes("libur") ||
      !label.includes("cuti")
    ) {
      return;
    }

    const candidateUrl = resolveCandidateUrl(href, sourceUrl);
    if (!candidateUrl) {
      return;
    }

    if (isOfficialKemenkoPmkUrl(candidateUrl)) {
      candidates.push(candidateUrl.split("#")[0]);
    }
  });

  $("loc").each((_index, element) => {
    const loc = compactText($(element).text());
    const label = loc.toLowerCase();
    if (
      label.includes(String(year)) &&
      label.includes("libur") &&
      label.includes("cuti") &&
      isOfficialKemenkoPmkUrl(loc)
    ) {
      candidates.push(loc.split("#")[0]);
    }
  });

  const officialUrlPattern =
    /https?:\/\/(?:www\d?\.)?kemenkopmk\.go\.id\/[^\s"'<>)]*libur[^\s"'<>)]*cuti[^\s"'<>)]*/gi;
  for (const match of html.matchAll(officialUrlPattern)) {
    const candidateUrl = match[0].replace(/[.,;]+$/g, "");
    if (
      candidateUrl.includes(String(year)) &&
      isOfficialKemenkoPmkUrl(candidateUrl)
    ) {
      candidates.push(candidateUrl.split("#")[0]);
    }
  }

  return unique(candidates);
}

function getOrigin(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

function isUnavailableOriginError(error: unknown): boolean {
  return (
    axios.isAxiosError(error) &&
    ["ECONNABORTED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET"].includes(
      String(error.code),
    ) &&
    !error.response
  );
}

async function fetchHtml(
  url: string,
  options: FetchHtmlOptions = {},
): Promise<string | undefined> {
  const origin = getOrigin(url);
  if (origin && options.unavailableOrigins?.has(origin)) {
    return undefined;
  }

  try {
    const response = await axios.get<string>(url, {
      timeout: options.timeoutMs ?? 15000,
      headers: REQUEST_HEADERS,
      responseType: "text",
      validateStatus: (status) => status >= 200 && status < 400,
    });

    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      logger.debug({ url }, "Candidate holiday source returned 404");
      return undefined;
    }

    if (origin && isUnavailableOriginError(error)) {
      options.unavailableOrigins?.add(origin);
    }

    const log = options.warnOnFailure === false ? logger.debug : logger.warn;
    log.call(
      logger,
      { url, error },
      "Failed to fetch candidate holiday source",
    );
    return undefined;
  }
}

async function fetchJson(url: string): Promise<unknown | undefined> {
  try {
    const response = await axios.get<unknown>(url, {
      timeout: STRUCTURED_PROVIDER_TIMEOUT_MS,
      headers: REQUEST_HEADERS,
      responseType: "json",
      validateStatus: (status) => status >= 200 && status < 400,
    });

    return response.data;
  } catch (error) {
    logger.warn({ url, error }, "Failed to fetch structured holiday source");
    return undefined;
  }
}

async function fetchReaderHtml(url: string): Promise<string | undefined> {
  if (!isOfficialKemenkoPmkUrl(url)) {
    return undefined;
  }

  return fetchHtml(`https://r.jina.ai/${url}`, {
    timeoutMs: 2000,
    warnOnFailure: false,
  });
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timeout: NodeJS.Timeout;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      reject(new HttpError(504, `${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timeout);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractArrayPayload(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (!isRecord(payload)) {
    return [];
  }

  for (const key of [
    "data",
    "holidays",
    "holiday",
    "items",
    "result",
    "results",
  ]) {
    const value = payload[key];
    if (Array.isArray(value)) {
      return value;
    }
  }

  return [];
}

function getStringField(
  record: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return undefined;
}

function getBooleanField(
  record: Record<string, unknown>,
  keys: string[],
): boolean | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "boolean") {
      return value;
    }

    if (typeof value === "number") {
      return value === 1;
    }
  }

  return undefined;
}

function normalizeStructuredHolidays(
  payload: unknown,
  year: number,
): ScrapedHoliday[] {
  const items = extractArrayPayload(payload);
  const holidays: ScrapedHoliday[] = [];

  for (const item of items) {
    if (!isRecord(item)) {
      continue;
    }

    const date = getStringField(item, [
      "date",
      "tanggal",
      "holiday_date",
      "holidayDate",
      "tgl",
    ]);
    const name = getStringField(item, [
      "name",
      "description",
      "keterangan",
      "holiday_name",
      "holidayName",
      "localName",
      "summary",
    ]);

    if (!date || !name || !date.startsWith(`${year}-`)) {
      continue;
    }

    const isCuti =
      getBooleanField(item, [
        "is_cuti",
        "isCuti",
        "is_cuti_bersama",
        "isCutiBersama",
      ]) ?? /cuti\s+bersama/i.test(name);

    const isNationalHoliday = getBooleanField(item, [
      "is_national_holiday",
      "isNationalHoliday",
    ]);

    let type: HolidayType;
    if (isNationalHoliday !== undefined) {
      type = isNationalHoliday ? HolidayType.PUBLIC_HOLIDAY : HolidayType.CUTI_BERSAMA;
    } else {
      type = isCuti ? HolidayType.CUTI_BERSAMA : HolidayType.PUBLIC_HOLIDAY;
    }

    holidays.push({
      date,
      name: normalizeName(name),
      type,
    });
  }

  return deduplicateHolidays(holidays);
}

function hasUsefulHolidayData(holidays: ScrapedHoliday[]): boolean {
  return (
    holidays.length >= 5 &&
    holidays.some((holiday) => holiday.type === HolidayType.PUBLIC_HOLIDAY) &&
    holidays.some((holiday) => holiday.type === HolidayType.CUTI_BERSAMA)
  );
}

async function getStructuredProviderResult(
  sourceUrl: string,
  year: number,
): Promise<ProviderResult | undefined> {
  const payload = await fetchJson(sourceUrl);
  if (!payload) {
    return undefined;
  }

  const holidays = normalizeStructuredHolidays(payload, year);
  if (!hasUsefulHolidayData(holidays)) {
    logger.warn(
      { sourceUrl, parsedCount: holidays.length },
      "Structured holiday source did not return enough usable records",
    );
    return undefined;
  }

  return {
    sourceUrl,
    holidays,
  };
}

function buildStructuredProviderUrls(year: number): string[] {
  return [
    `https://date.nager.at/api/v3/PublicHolidays/${year}/ID`,
  ];
}

async function getStructuredProviderData(
  year: number,
): Promise<ProviderResult | undefined> {
  for (const sourceUrl of buildStructuredProviderUrls(year)) {
    const result = await getStructuredProviderResult(sourceUrl, year);
    if (result) {
      logger.info(
        {
          year,
          sourceUrl: result.sourceUrl,
          scrapedCount: result.holidays.length,
          publicHolidays: result.holidays.filter(
            (holiday) => holiday.type === HolidayType.PUBLIC_HOLIDAY,
          ).length,
          cutiBersama: result.holidays.filter(
            (holiday) => holiday.type === HolidayType.CUTI_BERSAMA,
          ).length,
        },
        "Using structured holiday provider",
      );
      return result;
    }
  }

  return undefined;
}

function isValidHolidaySource(html: string, year: number): boolean {
  const holidays = parseHolidayHtml(html, year);
  return (
    holidays.some((holiday) => holiday.type === HolidayType.PUBLIC_HOLIDAY) &&
    holidays.some((holiday) => holiday.type === HolidayType.CUTI_BERSAMA)
  );
}

async function findFirstValidCandidate(
  candidateUrls: Iterable<string>,
  year: number,
): Promise<SourceDocument | undefined> {
  const urls = unique([...candidateUrls]);
  let currentIndex = 0;
  let sourceDocument: SourceDocument | undefined;
  const unavailableOrigins = new Set<string>();

  const worker = async () => {
    while (!sourceDocument && currentIndex < urls.length) {
      const candidateUrl = urls[currentIndex];
      currentIndex += 1;

      const html = await fetchHtml(candidateUrl, {
        timeoutMs: 3000,
        unavailableOrigins,
        warnOnFailure: false,
      });
      if (html && isValidHolidaySource(html, year)) {
        sourceDocument = {
          url: candidateUrl,
          html,
        };
        continue;
      }

      const origin = getOrigin(candidateUrl);
      if (origin && unavailableOrigins.has(origin)) continue;

      const readerHtml = await fetchReaderHtml(candidateUrl);
      if (readerHtml && isValidHolidaySource(readerHtml, year)) {
        sourceDocument = {
          url: candidateUrl,
          html: readerHtml,
        };
      }
    }
  };

  await Promise.all(Array.from({ length: 8 }, () => worker()));
  return sourceDocument;
}

async function discoverOfficialSourceDocument(
  year: number,
): Promise<SourceDocument | undefined> {
  logger.info({ year }, "Discovering official holiday source");

  const candidateUrls = new Set<string>(buildGenericArticleCandidates(year));
  const directCandidate = await findFirstValidCandidate(candidateUrls, year);
  if (directCandidate) {
    logger.info(
      { year, sourceUrl: directCandidate.url },
      "Discovered official holiday source",
    );
    return directCandidate;
  }

  const searchCandidateUrls = new Set<string>();
  for (const discoveryUrl of buildSearchDiscoveryUrls(year)) {
    const html = await fetchHtml(discoveryUrl, {
      timeoutMs: 10000,
      warnOnFailure: false,
    });
    if (!html) {
      continue;
    }

    for (const candidateUrl of extractCandidateUrls(html, discoveryUrl, year)) {
      searchCandidateUrls.add(candidateUrl);
    }
  }

  const searchCandidate = await findFirstValidCandidate(
    searchCandidateUrls,
    year,
  );
  if (searchCandidate) {
    logger.info(
      { year, sourceUrl: searchCandidate.url },
      "Discovered official holiday source",
    );
    return searchCandidate;
  }

  const unavailableDiscoveryOrigins = new Set<string>();
  for (const discoveryUrl of buildDiscoveryUrls(year)) {
    const html = await fetchHtml(discoveryUrl, {
      timeoutMs: 5000,
      unavailableOrigins: unavailableDiscoveryOrigins,
    });
    if (!html) {
      continue;
    }

    if (isValidHolidaySource(html, year)) {
      return { url: discoveryUrl, html };
    }

    for (const candidateUrl of extractCandidateUrls(html, discoveryUrl, year)) {
      candidateUrls.add(candidateUrl);
    }
  }

  const discoveredSource = await findFirstValidCandidate(candidateUrls, year);
  if (discoveredSource) {
    logger.info(
      { year, sourceUrl: discoveredSource.url },
      "Discovered official holiday source",
    );
    return discoveredSource;
  }

  return undefined;
}

async function getSourceDocument(year: number): Promise<SourceDocument> {
  const discoveredSource = await discoverOfficialSourceDocument(year);
  if (discoveredSource) {
    return discoveredSource;
  }

  if (env.SCRAPER_SOURCE_URL_TEMPLATE) {
    const url = env.SCRAPER_SOURCE_URL_TEMPLATE.replace("{year}", String(year));
    const html = await fetchHtml(url);
    if (html && isValidHolidaySource(html, year)) {
      return { url, html };
    }
  }

  throw new HttpError(
    400,
    `Could not discover an official holiday source for ${year}. The government may not have published it yet.`,
  );
}

async function upsertHolidays(
  holidays: ScrapedHoliday[],
  year: number,
): Promise<number> {
  let count = 0;

  for (const holiday of holidays) {
    await prisma.holiday.upsert({
      where: {
        holiday_date_type_unique: {
          date: toUtcDate(holiday.date),
          type: holiday.type,
        },
      },
      create: {
        date: toUtcDate(holiday.date),
        name: holiday.name,
        type: holiday.type,
        year,
      },
      update: {
        name: holiday.name,
        year,
      },
    });
    count += 1;
  }

  return count;
}

async function scrapeHolidaysInternal(year: number, persist: boolean): Promise<ScrapeResult> {
  const skbHolidays = readSkb(year);
  if (skbHolidays) {
    const existing = persist ? await prisma.holiday.findMany({ where: { year } }) : [];
    const skbDates = new Set(skbHolidays.map((h) => h.date));
    const stale = existing.filter((h) => !skbDates.has(h.date.toISOString().slice(0, 10)));
    const wrongTypes = existing.filter((h) => skbDates.has(h.date.toISOString().slice(0, 10)) && !skbHolidays.some((s) => s.date === h.date.toISOString().slice(0, 10) && s.type === h.type));
    if (stale.length) logger.warn({ year, datesNotInSkb: stale }, "Existing database holidays are absent from SKB and were retained");
    if (wrongTypes.length) logger.warn({ year, correctedTypes: wrongTypes }, "Existing database holiday types conflict with SKB and will be corrected");
    if (persist) {
      for (const holiday of skbHolidays) {
        await prisma.holiday.deleteMany({ where: { date: toUtcDate(holiday.date), type: { not: holiday.type } } });
      }
    }
    const upsertedCount = persist ? await upsertHolidays(skbHolidays, year) : 0;
    await checkSkbSources(year, skbHolidays);
    return { year, sourceUrl: `src/data/skb/${year}.json`, scrapedCount: skbHolidays.length, upsertedCount, holidays: skbHolidays };
  }
  logger.warn({ year }, "No SKB file found; using scrape and Google Calendar fallback");
  const structuredResult = await getStructuredProviderData(year);
  if (structuredResult) {
    const reconciled = await reconcileGoogleCalendar(year, structuredResult.holidays);
    const upsertedCount = persist ? await upsertHolidays(reconciled, year) : 0;
    logger.info(
      {
        year,
        sourceUrl: structuredResult.sourceUrl,
        scrapedCount: structuredResult.holidays.length,
        upsertedCount,
      },
      "Finished holiday scrape",
    );

    return {
      year,
      sourceUrl: structuredResult.sourceUrl,
      scrapedCount: structuredResult.holidays.length,
      upsertedCount,
      holidays: reconciled,
    };
  }

  let sourceDocument: SourceDocument;
  try {
    sourceDocument = await getSourceDocument(year);
  } catch (error) {
    const calendar = await fetchGoogleCalendar(year);
    if (!calendar.length) throw error;
    logger.warn({ year, error }, "Scrape failed; using Google Calendar holidays");
    const upsertedCount = persist ? await upsertHolidays(calendar, year) : 0;
    return { year, sourceUrl: "google-calendar", scrapedCount: calendar.length, upsertedCount, holidays: calendar };
  }
  const sourceUrl = sourceDocument.url;
  logger.info({ year, sourceUrl }, "Starting holiday scrape");

  const scraped = parseHolidayHtml(sourceDocument.html, year);
  const holidays = await reconcileGoogleCalendar(year, scraped);
  if (!holidays.length) {
    throw new HttpError(
      422,
      "No holidays could be parsed from the source page",
      {
        sourceUrl,
      },
    );
  }

  const reconciled = holidays;
  const upsertedCount = persist ? await upsertHolidays(reconciled, year) : 0;
  logger.info(
    {
      year,
      sourceUrl,
      scrapedCount: holidays.length,
      upsertedCount,
      publicHolidays: holidays.filter(
        (holiday) => holiday.type === HolidayType.PUBLIC_HOLIDAY,
      ).length,
      cutiBersama: holidays.filter(
        (holiday) => holiday.type === HolidayType.CUTI_BERSAMA,
      ).length,
    },
    "Finished holiday scrape",
  );

  return {
    year,
    sourceUrl,
    scrapedCount: reconciled.length,
    upsertedCount,
    holidays: reconciled,
  };
}

async function checkSkbSources(year: number, skb: ScrapedHoliday[]): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const [google, scrape] = await Promise.all([
      axios.get<string>("https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics", { timeout: 5000, signal: controller.signal, responseType: "text" })
        .then(({ data }) => parseGoogleHolidayCalendar(String(data), year))
        .catch((error) => { logger.warn({ year, error }, "Google Calendar check failed"); return []; }),
      axios.get<unknown>(`https://date.nager.at/api/v3/PublicHolidays/${year}/ID`, { timeout: 5000, signal: controller.signal })
        .then(({ data }) => normalizeStructuredHolidays(data, year))
        .catch((error) => { logger.warn({ year, error }, "Structured scrape check failed"); return []; }),
    ]);
    if (google.length) logDifferences(year, "Google Calendar", skb, google);
    if (scrape.length) logDifferences(year, "scrape", skb, scrape);
  } finally {
    clearTimeout(timeout);
  }
}

async function scrapeFromSources(year: number): Promise<{ holidays: ScrapedHoliday[] }> {
  const structured = await getStructuredProviderData(year);
  if (structured) return structured;
  const document = await getSourceDocument(year);
  const holidays = parseHolidayHtml(document.html, year);
  if (!holidays.length) throw new HttpError(422, "No holidays could be parsed", { sourceUrl: document.url });
  return { holidays };
}

function logDifferences(year: number, source: string, skb: ScrapedHoliday[], comparison: ScrapedHoliday[]) {
  const { missing, extra } = compareHolidayDates(skb, comparison);
  if (missing.length || extra.length) logger.warn({ year, source, missingFromSource: missing, extraInSource: extra }, "Holiday dates differ from SKB");
}

export async function scrapeHolidays(year: number, persist = true): Promise<ScrapeResult> {
  return withTimeout(
    scrapeHolidaysInternal(year, persist),
    SCRAPER_HARD_TIMEOUT_MS,
    `Holiday scrape for ${year}`,
  );
}
