/* Finds the date (and time) of an event in an email, for Greek and European emails.
 *
 * Betterbird's own "Convert To → Event" only knows English date words and US-style numbers. This finder reads
 * Greek and English month and weekday names (with or without accents, any case), European numeric dates
 * (24/12/2026, 24.12.2026, 24-12-2026, 24/12), ISO dates, day ranges ("15-16 Ιανουαρίου"), today/tomorrow words,
 * and times (10:00, 10.30, 3pm, 10 π.μ., "στις 10", ranges like 10:00-12:00 or "από 10:00 έως 12:00").
 *
 * guess() returns the first date that is not in the past (relative to when the email was sent), with the time
 * written next to it, in the shape Betterbird's event code uses: { start: {year, month (1-12), day, hour, minute},
 * end }, where hour/minute are null for an all-day event. Loaded by the background page (as ManosDates) and by the
 * tests (as a CommonJS module).
 */
"use strict";

(function (root) {
  // Normalized forms (lower case, no accents, final sigma as σ).
  const GREEK_MONTHS = [
    ["ιανουαριου", "ιανουαριοσ", "ιαν"],
    ["φεβρουαριου", "φεβρουαριοσ", "φεβ"],
    ["μαρτιου", "μαρτιοσ", "μαρ"],
    ["απριλιου", "απριλιοσ", "απρ"],
    ["μαιου", "μαιοσ", "μαι"],
    ["ιουνιου", "ιουνιοσ", "ιουν"],
    ["ιουλιου", "ιουλιοσ", "ιουλ"],
    ["αυγουστου", "αυγουστοσ", "αυγ"],
    ["σεπτεμβριου", "σεπτεμβριοσ", "σεπτ", "σεπ"],
    ["οκτωβριου", "οκτωβριοσ", "οκτ"],
    ["νοεμβριου", "νοεμβριοσ", "νοεμ", "νοε"],
    ["δεκεμβριου", "δεκεμβριοσ", "δεκ"],
  ];
  const ENGLISH_MONTHS = [
    ["january", "jan"],
    ["february", "feb"],
    ["march", "mar"],
    ["april", "apr"],
    ["may"],
    ["june", "jun"],
    ["july", "jul"],
    ["august", "aug"],
    ["september", "sept", "sep"],
    ["october", "oct"],
    ["november", "nov"],
    ["december", "dec"],
  ];
  const MONTHS = new Map();
  for (const list of [GREEK_MONTHS, ENGLISH_MONTHS]) {
    list.forEach((words, i) => words.forEach(w => MONTHS.set(w, i + 1)));
  }

  // 0 = Sunday, as Date.getDay().
  const WEEKDAYS = new Map([
    ["κυριακη", 0], ["κυριακησ", 0], ["δευτερα", 1], ["δευτερασ", 1], ["τριτη", 2], ["τριτησ", 2],
    ["τεταρτη", 3], ["τεταρτησ", 3], ["πεμπτη", 4], ["πεμπτησ", 4], ["παρασκευη", 5], ["παρασκευησ", 5],
    ["σαββατο", 6], ["σαββατου", 6],
    ["sunday", 0], ["monday", 1], ["tuesday", 2], ["wednesday", 3], ["thursday", 4], ["friday", 5], ["saturday", 6],
  ]);

  // Days from the email's date.
  const RELATIVE = new Map([
    ["σημερα", 0], ["αυριο", 1], ["μεθαυριο", 2],
    ["today", 0], ["tomorrow", 1], ["day after tomorrow", 2],
  ]);

  const alternation = words =>
    [...words].sort((a, b) => b.length - a.length).map(w => w.replace(/ /g, "\\s+")).join("|");
  const MONTH = alternation(MONTHS.keys());
  const WEEKDAY = alternation(WEEKDAYS.keys());
  const RELATIVE_WORD = alternation(RELATIVE.keys());
  const AMPM = "π\\.?\\s?μ\\.?|μ\\.?\\s?μ\\.?|a\\.?\\s?m\\.?|p\\.?\\s?m\\.?";
  const ORDINAL = "(?:η|ησ|st|nd|rd|th)?";

  const DATE_PATTERNS = [
    // 15-16 Ιανουαρίου [2027]: several days.
    ["dayRange", new RegExp(`(?<![\\p{L}\\d])(\\d{1,2})${ORDINAL}\\s*[-–]\\s*(\\d{1,2})${ORDINAL}\\s*(?:του\\s+|of\\s+)?(${MONTH})\\.?(?![\\p{L}])(?:,?\\s*(\\d{4})(?!\\d))?`, "gu")],
    // 24 Δεκεμβρίου 2026, 24η Δεκ., 24th of December
    ["dayMonth", new RegExp(`(?<![\\p{L}\\d])(\\d{1,2})${ORDINAL}\\.?\\s*(?:του\\s+|of\\s+)?(${MONTH})\\.?(?![\\p{L}])(?:,?\\s*(\\d{4})(?!\\d))?`, "gu")],
    // December 24, 2026
    ["monthDay", new RegExp(`(?<![\\p{L}\\d])(${MONTH})\\.?\\s+(\\d{1,2})${ORDINAL}(?![\\p{L}\\d:.])(?:,?\\s*(\\d{4})(?!\\d))?`, "gu")],
    // 2026-12-24
    ["iso", /(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/gu],
    // 24/12/2026, 24.12.2026, 24-12-26, 24/12
    ["numeric", /(?<![\d./-])(\d{1,2})([./-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?!\d|[./-]\d)/gu],
    ["relative", new RegExp(`(?<![\\p{L}])(${RELATIVE_WORD})(?![\\p{L}])`, "gu")],
    ["weekday", new RegExp(`(?<![\\p{L}])(${WEEKDAY})(?![\\p{L}])`, "gu")],
  ];

  const TIME_PATTERNS = [
    // 10:00, 10.30, 3:30 pm, 10:00 μ.μ. (not prices such as 12.50 €)
    ["clock", new RegExp(`(?<![\\d:.€$])([01]?\\d|2[0-3])[:.]([0-5]\\d)(?!\\d|[:.]\\d|\\s?(?:€|\\$|(?:ευρω|eur)(?![\\p{L}])))(?:\\s*(${AMPM})(?![\\p{L}]))?`, "gu")],
    // 3pm, 10 π.μ.
    ["ampm", new RegExp(`(?<![\\d:.])(1[0-2]|0?[1-9])\\s*(${AMPM})(?![\\p{L}])`, "gu")],
    // στις 10, at 10
    ["cue", new RegExp(`(?<![\\p{L}])(?:στισ|στη|στην|ωρα|at|@)\\s+(\\d{1,2})(?![\\d:.,]|\\s*(?:${MONTH})(?![\\p{L}]))`, "gu")],
  ];
  const RANGE_BETWEEN = /^\s*(?:-|–|—|εωσ|ωσ|μεχρι|to|until|till)\s*$/u;

  // Time zones written right after a time. Named zones follow daylight saving time: "15:00 CET" in July is taken
  // as Central European time, as people mean it. "GMT+2", "UTC−5", "(UTC+02:00)" are fixed offsets; "GMT" and
  // "UTC" alone are UTC.
  const ZONE_PHRASES = new Map([
    ["uk time", "Europe/London"], ["london time", "Europe/London"], ["british time", "Europe/London"],
    ["british summer time", "Europe/London"], ["ωρα αγγλιασ", "Europe/London"], ["ωρα λονδινου", "Europe/London"],
    ["ωρα ηνωμενου βασιλειου", "Europe/London"], ["ωρα βρετανιασ", "Europe/London"],
    ["greek time", "Europe/Athens"], ["athens time", "Europe/Athens"], ["ωρα ελλαδοσ", "Europe/Athens"],
    ["ωρα ελλαδασ", "Europe/Athens"], ["ελληνικη ωρα", "Europe/Athens"], ["ωρα αθηνασ", "Europe/Athens"],
    ["eastern european time", "Europe/Athens"], ["eastern european standard time", "Europe/Athens"],
    ["eastern european summer time", "Europe/Athens"],
    ["central european time", "Europe/Berlin"], ["central european standard time", "Europe/Berlin"],
    ["central european summer time", "Europe/Berlin"], ["brussels time", "Europe/Brussels"],
    ["paris time", "Europe/Paris"], ["berlin time", "Europe/Berlin"], ["ωρα βρυξελλων", "Europe/Brussels"],
    ["ωρα κεντρικησ ευρωπησ", "Europe/Berlin"],
    ["western european time", "Europe/Lisbon"], ["irish time", "Europe/Dublin"],
    ["cyprus time", "Asia/Nicosia"], ["ωρα κυπρου", "Asia/Nicosia"],
    ["eastern time", "America/New_York"], ["new york time", "America/New_York"], ["central time", "America/Chicago"],
    ["mountain time", "America/Denver"], ["pacific time", "America/Los_Angeles"],
    ["greenwich mean time", "UTC"], ["coordinated universal time", "UTC"],
  ]);
  // Matched in capitals only, in the original text.
  const ZONE_ABBREVIATIONS = new Map([
    ["UTC", "UTC"], ["GMT", "UTC"], ["BST", "Europe/London"], ["WET", "Europe/Lisbon"], ["WEST", "Europe/Lisbon"],
    ["CET", "Europe/Berlin"], ["CEST", "Europe/Berlin"], ["EET", "Europe/Athens"], ["EEST", "Europe/Athens"],
    ["MSK", "Europe/Moscow"], ["EST", "America/New_York"], ["EDT", "America/New_York"], ["ET", "America/New_York"],
    ["CST", "America/Chicago"], ["CDT", "America/Chicago"], ["CT", "America/Chicago"], ["MST", "America/Denver"],
    ["MDT", "America/Denver"], ["PST", "America/Los_Angeles"], ["PDT", "America/Los_Angeles"],
    ["PT", "America/Los_Angeles"], ["JST", "Asia/Tokyo"], ["AEST", "Australia/Sydney"], ["AEDT", "Australia/Sydney"],
  ]);
  // A city right after the time, as Zoom writes it ("03:00 PM Athens").
  const ZONE_CITIES = new Map([
    ["athens", "Europe/Athens"], ["αθηνα", "Europe/Athens"], ["london", "Europe/London"], ["λονδινο", "Europe/London"],
    ["paris", "Europe/Paris"], ["berlin", "Europe/Berlin"], ["brussels", "Europe/Brussels"],
    ["amsterdam", "Europe/Amsterdam"], ["rome", "Europe/Rome"], ["madrid", "Europe/Madrid"],
    ["lisbon", "Europe/Lisbon"], ["dublin", "Europe/Dublin"], ["nicosia", "Asia/Nicosia"],
    ["istanbul", "Europe/Istanbul"], ["new york", "America/New_York"], ["chicago", "America/Chicago"],
    ["los angeles", "America/Los_Angeles"], ["tokyo", "Asia/Tokyo"],
  ]);
  const ZONE_PATTERNS = [
    ["offset", /(?<![\p{L}])(?:utc|gmt)\s*([+\-−–])\s*(\d{1,2})(?::?([0-5]\d))?(?!\d)/u],
    ["iana", /(?<![\p{L}/])((?:africa|america|asia|atlantic|australia|europe|pacific)\/[a-z_]+(?:\/[a-z_]+)?)(?![\p{L}/])/u],
    ["phrase", new RegExp(`(?<![\\p{L}])(${alternation(ZONE_PHRASES.keys())})(?![\\p{L}])`, "u")],
    ["city", new RegExp(`(?<![\\p{L}])(${alternation(ZONE_CITIES.keys())})(?![\\p{L}])`, "u")],
  ];
  const ZONE_ABBREVIATION = new RegExp(`(?<![\\p{L}])(${alternation(ZONE_ABBREVIATIONS.keys())})(?![\\p{L}])`, "u");
  const ZONE_WINDOW = 45;

  /** Lower case, accents removed, final sigma as σ; keeps the length, so positions match the (NFC) original. */
  function normalize(text) {
    const nfc = String(text ?? "").normalize("NFC");
    let out = "";
    for (const ch of nfc) {
      if (ch.length > 1) {
        out += ch;
        continue;
      }
      let n = ch.normalize("NFD")[0].toLowerCase();
      if (n === "ς") {
        n = "σ";
      }
      out += n.length === 1 ? n : ch;
    }
    return out;
  }

  /**
   * Drops what an email quotes from earlier ones: lines starting with ">", and everything from a reply header
   * ("On … wrote:", "Στις … έγραψε:", "-----Original Message-----", an Outlook "From: … Sent: …" block) on.
   * Lines naming when something was sent ("Sent:", "Date:", "Στάλθηκε:", "Ημερομηνία:") are dropped too.
   * With forwarded: true the header blocks are kept, because a forwarded email's content comes after them.
   */
  function stripQuoted(text, { forwarded = false } = {}) {
    const lines = String(text ?? "").split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const n = normalize(lines[i]).trim();
      const next = normalize(lines[i + 1] || "").trim();
      if (!forwarded) {
        if (/^-{2,}\s*(original message|αρχικο μηνυμα)\s*-{2,}$/u.test(n)) {
          break;
        }
        if ((/^on\s/u.test(n) && (n.endsWith("wrote:") || next.endsWith("wrote:"))) ||
            (/^στισ\s/u.test(n) && (n.endsWith("εγραψε:") || next.endsWith("εγραψε:")))) {
          break;
        }
        if (/^(from|απο):\s/u.test(n) &&
            lines.slice(i + 1, i + 5).some(l => /^(sent|date|σταλθηκε|ημερομηνια|to|προσ):\s/u.test(normalize(l).trim()))) {
          break;
        }
      }
      if (/^>/.test(lines[i].trim()) || /^(sent|date|σταλθηκε|ημερομηνια|απεσταλη):\s/u.test(n)) {
        continue;
      }
      out.push(lines[i]);
    }
    return out.join("\n");
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function validDate(year, month, day) {
    const d = new Date(year, month - 1, day);
    return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
  }

  /**
   * A date without a year: the nearest one around when the email was sent, the future counting four times
   * nearer than the past. Sent on 21 December: "15 Ιανουαρίου" is next January, "10/12" eleven days ago;
   * sent on 3 January, "28 Δεκεμβρίου" is a week ago.
   */
  function yearFor(month, day, now) {
    const today = startOfDay(now).getTime();
    let best = null;
    for (const year of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
      const t = new Date(year, month - 1, day).getTime();
      const cost = t >= today ? t - today : (today - t) * 4;
      if (best === null || cost < best.cost) {
        best = { year, cost };
      }
    }
    return best.year;
  }

  function fullYear(text) {
    if (!text) {
      return null;
    }
    const y = Number(text);
    return text.length === 2 ? 2000 + y : y;
  }

  function overlaps(spans, index, end) {
    return spans.some(s => index < s.end && end > s.index);
  }

  function findDates(norm, now, order) {
    const found = [];
    for (const [kind, re] of DATE_PATTERNS) {
      re.lastIndex = 0;
      for (const m of norm.matchAll(re)) {
        const index = m.index;
        const end = index + m[0].length;
        if (overlaps(found, index, end)) {
          continue;
        }
        let year = null, month, day, endDay = null;
        if (kind === "dayRange") {
          [day, endDay, month, year] = [Number(m[1]), Number(m[2]), MONTHS.get(m[3]), fullYear(m[4])];
          if (endDay <= day) {
            continue;
          }
        } else if (kind === "dayMonth") {
          [day, month, year] = [Number(m[1]), MONTHS.get(m[2]), fullYear(m[3])];
        } else if (kind === "monthDay") {
          [month, day, year] = [MONTHS.get(m[1]), Number(m[2]), fullYear(m[3])];
        } else if (kind === "iso") {
          [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
        } else if (kind === "numeric") {
          const [a, sep, b] = [Number(m[1]), m[2], Number(m[3])];
          year = fullYear(m[4]);
          if (year === null && sep !== "/") {
            continue; // 10.30 is a time, 3-4 a range of numbers
          }
          if (a > 12 && b <= 12) {
            [day, month] = [a, b];
          } else if (a <= 12 && b > 12) {
            [month, day] = [a, b];
          } else {
            [day, month] = order === "mdy" ? [b, a] : [a, b];
          }
        } else if (kind === "relative" || kind === "weekday") {
          const d = startOfDay(now);
          if (kind === "relative") {
            d.setDate(d.getDate() + RELATIVE.get(m[1].replace(/\s+/g, " ")));
          } else {
            const ahead = (WEEKDAYS.get(m[1]) - d.getDay() + 7) % 7 || 7;
            d.setDate(d.getDate() + ahead);
          }
          [year, month, day] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];
        }
        if (!month || month > 12 || !day) {
          continue;
        }
        if (year === null) {
          year = yearFor(month, day, now);
        }
        if (!validDate(year, month, day) || (endDay && !validDate(year, month, endDay))) {
          continue;
        }
        found.push({ kind, index, end, year, month, day, endDay });
      }
    }
    // A weekday counts only when no date is written out ("Τρίτη 24 Δεκεμβρίου" is the 24th).
    const written = found.filter(f => f.kind !== "weekday");
    return (written.length ? written : found).sort((a, b) => a.index - b.index);
  }

  function hour24(hour, ampm) {
    if (!ampm) {
      return hour;
    }
    const pm = /^[pμ]/u.test(ampm);
    if (pm && hour < 12) {
      return hour + 12;
    }
    if (!pm && hour === 12) {
      return 0;
    }
    return hour;
  }

  function findTimes(norm, dateSpans) {
    const found = [];
    for (const [kind, re] of TIME_PATTERNS) {
      re.lastIndex = 0;
      for (const m of norm.matchAll(re)) {
        const index = m.index;
        const end = index + m[0].length;
        if (overlaps(dateSpans, index, end) || overlaps(found, index, end)) {
          continue;
        }
        let hour, minute;
        if (kind === "clock") {
          [hour, minute] = [hour24(Number(m[1]), m[3]), Number(m[2])];
        } else if (kind === "ampm") {
          [hour, minute] = [hour24(Number(m[1]), m[2]), 0];
        } else {
          [hour, minute] = [Number(m[1]), 0];
        }
        if (hour > 23) {
          continue;
        }
        found.push({ index, end, hour, minute });
      }
    }
    found.sort((a, b) => a.index - b.index);
    // 10:00-12:00, από 10:00 έως 12:00
    const times = [];
    for (let i = 0; i < found.length; i++) {
      const t = found[i];
      const next = found[i + 1];
      if (next && RANGE_BETWEEN.test(norm.slice(t.end, next.index))) {
        times.push({ ...t, end: next.end, until: { hour: next.hour, minute: next.minute } });
        i++;
      } else {
        times.push(t);
      }
    }
    return times;
  }

  /** The time written right after a date (within 80 characters), or right before it (within 40). */
  function timeFor(date, times) {
    return (
      times.find(t => t.index >= date.end && t.index - date.end <= 80) ||
      [...times].reverse().find(t => t.end <= date.index && date.index - t.end <= 40) ||
      null
    );
  }

  function validZone(zone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * The time zone written right after a time (on the same line, within 45 characters):
   * { zone: "Europe/London" } or { offset: minutes east of UTC }, with where it ends; or null.
   */
  function zoneAfter(original, norm, from) {
    const lineEnd = norm.indexOf("\n", from);
    const to = Math.min(from + ZONE_WINDOW, lineEnd < 0 ? norm.length : lineEnd);
    const windowNorm = norm.slice(from, to);
    const windowOriginal = original.slice(from, to);
    const hits = [];
    for (const [kind, re] of ZONE_PATTERNS) {
      const m = re.exec(windowNorm);
      if (!m) {
        continue;
      }
      if (kind === "offset") {
        const sign = m[1] === "+" ? 1 : -1;
        const minutes = sign * (Number(m[2]) * 60 + Number(m[3] || 0));
        if (Math.abs(minutes) <= 14 * 60) {
          hits.push({ index: m.index, end: m.index + m[0].length, offset: minutes });
        }
      } else if (kind === "iana") {
        if (validZone(m[1])) {
          hits.push({ index: m.index, end: m.index + m[0].length, zone: new Intl.DateTimeFormat("en-US", { timeZone: m[1] }).resolvedOptions().timeZone });
        }
      } else {
        const zone = (kind === "phrase" ? ZONE_PHRASES : ZONE_CITIES).get(m[1].replace(/\s+/g, " "));
        hits.push({ index: m.index, end: m.index + m[0].length, zone });
      }
    }
    const abbr = ZONE_ABBREVIATION.exec(windowOriginal);
    if (abbr) {
      hits.push({ index: abbr.index, end: abbr.index + abbr[0].length, zone: ZONE_ABBREVIATIONS.get(abbr[1]) });
    }
    if (!hits.length) {
      return null;
    }
    // The nearest to the time; "GMT+2" beats the "GMT" inside it.
    hits.sort((a, b) => a.index - b.index || b.end - a.end);
    const hit = hits[0];
    return { ...hit, end: from + hit.end };
  }

  /** Minutes east of UTC of a zone at a moment. */
  function zoneOffset(zone, utcMillis) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(new Date(utcMillis));
    const get = type => Number(parts.find(p => p.type === type).value);
    return (Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - utcMillis) / 60000;
  }

  /** A wall-clock time in a zone (or at a fixed offset) as UTC fields, marked utc: true. */
  function toUtc(f, { zone, offset }) {
    const wall = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute);
    let utc;
    if (zone) {
      const first = zoneOffset(zone, wall);
      utc = wall - first * 60000;
      const second = zoneOffset(zone, utc);
      if (second !== first) {
        utc = wall - second * 60000;
      }
    } else {
      utc = wall - offset * 60000;
    }
    const d = new Date(utc);
    return {
      year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
      hour: d.getUTCHours(), minute: d.getUTCMinutes(), utc: true,
    };
  }

  /**
   * @param {string} text - subject and body, or the selected text
   * @param {{now?: Date, order?: "dmy"|"mdy"}} options - now: when the email was sent; order: how to read
   *   numeric dates that could be either (05/01): day first (default) or month first
   * @returns {?{start: object, end: ?object, text: string}}
   */
  function guess(text, { now = new Date(), order = "dmy" } = {}) {
    const original = String(text ?? "").normalize("NFC").slice(0, 20000);
    const norm = normalize(original);
    const dates = findDates(norm, now, order);
    if (!dates.length) {
      return null;
    }
    const times = findTimes(norm, dates);
    const candidates = dates.map(d => {
      const t = timeFor(d, times);
      const when = new Date(d.year, d.month - 1, d.day, t ? t.hour : 0, t ? t.minute : 0);
      return { d, t, notPast: t ? when >= now : when >= startOfDay(now) };
    });
    const { d, t } = candidates.find(c => c.notPast) || candidates[0];

    let start = { year: d.year, month: d.month, day: d.day, hour: t ? t.hour : null, minute: t ? t.minute : null };
    let end = null;
    if (!t) {
      // All day; the end is the last day (Betterbird's code adds the day after).
      end = { year: d.year, month: d.month, day: d.endDay || d.day, hour: null, minute: null };
    } else if (t.until) {
      end = { year: d.year, month: d.month, day: d.day, hour: t.until.hour, minute: t.until.minute };
    }
    let from = t ? Math.min(d.index, t.index) : d.index;
    let to = t ? Math.max(d.end, t.end) : d.end;

    // A time zone after the time: hand over UTC, the event window shows it in the user's own zone.
    let zone = null;
    if (t) {
      const z = zoneAfter(original, norm, Math.max(d.end, t.end));
      if (z) {
        zone = z.zone || `UTC${z.offset < 0 ? "−" : "+"}${Math.floor(Math.abs(z.offset) / 60)}${Math.abs(z.offset) % 60 ? ":" + String(Math.abs(z.offset) % 60).padStart(2, "0") : ""}`;
        start = toUtc(start, z);
        if (end) {
          end = toUtc(end, z);
        }
        to = Math.max(to, z.end);
        from = Math.min(from, to);
      }
    }
    // "3pm (UK time" ends inside parentheses: close them.
    let snippet = original.slice(from, to).replace(/\s+/g, " ").trim().replace(/^\)+\s*/, "");
    const unclosed = (snippet.match(/\(/g) || []).length - (snippet.match(/\)/g) || []).length;
    if (unclosed > 0) {
      snippet += ")".repeat(unclosed);
    }
    const result = { start, end, text: snippet };
    if (zone) {
      result.zone = zone;
    }
    return result;
  }

  const api = { guess, stripQuoted, normalize };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ManosDates = api;
  }
})(this);
