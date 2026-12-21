"use strict";
// The date finder in src/dates.js. "Now" is Monday 21 December 2026, 09:00 (when the email was sent).
const test = require("node:test");
const assert = require("node:assert/strict");
const { guess, stripQuoted, normalize } = require("../src/dates.js");

const now = new Date(2026, 11, 21, 9, 0);
const at = (text, options = {}) => guess(text, { now, ...options });
const day = (year, month, d, hour = null, minute = null) => ({ year, month, day: d, hour, minute });

test("normalize: lower case, no accents, final sigma; same length", () => {
  const s = "ΤΡΊΤΗ 29 Δεκεμβρίου, στις Μαΐου";
  assert.equal(normalize(s), "τριτη 29 δεκεμβριου, στισ μαιου");
  assert.equal(normalize(s).length, s.normalize("NFC").length);
});

test("Greek: weekday, day, month name, year and time", () => {
  const g = at("Συνάντηση την Τρίτη 29 Δεκεμβρίου 2026 στις 10:00 στο γραφείο");
  assert.deepEqual(g.start, day(2026, 12, 29, 10, 0));
  assert.equal(g.end, null);
  assert.equal(g.text, "29 Δεκεμβρίου 2026 στις 10:00");
});

test("Greek: capitals, no accents, abbreviations and ordinals", () => {
  assert.deepEqual(at("ΣΕΜΙΝΑΡΙΟ 30 ΔΕΚΕΜΒΡΙΟΥ ΣΤΙΣ 12:30").start, day(2026, 12, 30, 12, 30));
  assert.deepEqual(at("Προθεσμία: 8 Ιαν.").start, day(2027, 1, 8));
  assert.deepEqual(at("Η 24η Δεκεμβρίου").start, day(2026, 12, 24));
  assert.deepEqual(at("Εξεταστική από 5 Μαΐου").start, day(2027, 5, 5));
});

test("a date without a year: the nearest one, preferring the future", () => {
  assert.deepEqual(at("Ημερίδα 15 Ιανουαρίου").start, day(2027, 1, 15));
  // a few days ago: this year (an email about something just past)
  assert.deepEqual(at("Δείτε τις φωτογραφίες από τις 18 Δεκεμβρίου").start, day(2026, 12, 18));
  // sent in early January about late December: last year
  assert.deepEqual(guess("Ευχαριστούμε για τις 28 Δεκεμβρίου", { now: new Date(2027, 0, 3) }).start, day(2026, 12, 28));
});

test("European numeric dates, with and without year", () => {
  assert.deepEqual(at("Θα σας δω 24/12 στις 18:30").start, day(2026, 12, 24, 18, 30));
  assert.deepEqual(at("Ημερομηνία εξέτασης 12.01.2027").start, day(2027, 1, 12));
  assert.deepEqual(at("Παράδοση 15-01-27").start, day(2027, 1, 15));
});

test("numeric dates that could be either: day first, or month first when set; impossible orders are fixed", () => {
  assert.deepEqual(at("05/01/2027").start, day(2027, 1, 5));
  assert.deepEqual(at("05/01/2027", { order: "mdy" }).start, day(2027, 5, 1));
  assert.deepEqual(at("12/30/2026").start, day(2026, 12, 30));
});

test("time ranges give an end time", () => {
  const g = at("24.12.2026, 10:00-12:00");
  assert.deepEqual(g.start, day(2026, 12, 24, 10, 0));
  assert.deepEqual(g.end, day(2026, 12, 24, 12, 0));
  assert.deepEqual(at("Τρίτη 29/12 από 10.30 έως 13.00").end, day(2026, 12, 29, 13, 0));
});

test("a range of days is one all-day event over those days", () => {
  const g = at("Συνέδριο 15-16 Ιανουαρίου 2027");
  assert.deepEqual(g.start, day(2027, 1, 15));
  assert.deepEqual(g.end, day(2027, 1, 16));
});

test("all-day: the end is the same day (Betterbird adds the day after)", () => {
  assert.deepEqual(at("Αργία 6 Ιανουαρίου").end, day(2027, 1, 6));
});

test("today, tomorrow, the day after, in Greek and English", () => {
  assert.deepEqual(at("Τα λέμε αύριο στις 9").start, day(2026, 12, 22, 9, 0));
  assert.deepEqual(at("μεθαύριο").start, day(2026, 12, 23));
  assert.deepEqual(at("Call today at 3pm").start, day(2026, 12, 21, 15, 0));
  assert.deepEqual(at("the day after tomorrow").start, day(2026, 12, 23));
});

test("a weekday alone is the next one; a weekday next to a date is ignored", () => {
  assert.deepEqual(at("Παρασκευή στις 11:00").start, day(2026, 12, 25, 11, 0));
  assert.deepEqual(at("Δευτέρα").start, day(2026, 12, 28)); // sent on a Monday: next Monday
  assert.deepEqual(at("on Wednesday 30 December").start, day(2026, 12, 30));
});

test("English dates and times", () => {
  assert.deepEqual(at("Meeting on December 30, 2026 at 3:30 pm").start, day(2026, 12, 30, 15, 30));
  assert.deepEqual(at("Deadline: 5 Jan").start, day(2027, 1, 5));
  assert.deepEqual(at("Kick-off 2027-01-10 14:00").start, day(2027, 1, 10, 14, 0));
});

test("am/pm and π.μ./μ.μ.", () => {
  assert.deepEqual(at("28/12 στις 5 μ.μ.").start, day(2026, 12, 28, 17, 0));
  assert.deepEqual(at("28/12 στις 12 π.μ.").start, day(2026, 12, 28, 0, 0));
  assert.deepEqual(at("Dec 28 at 12pm").start, day(2026, 12, 28, 12, 0));
});

test("the first date that is not past wins", () => {
  const g = at("Στις 10/12 στείλαμε την πρόσκληση. Η συνάντηση είναι στις 28/12 στις 11:00.");
  assert.deepEqual(g.start, day(2026, 12, 28, 11, 0));
});

test("a time written before the date counts", () => {
  assert.deepEqual(at("στις 10:00 την Τρίτη 29/12").start, day(2026, 12, 29, 10, 0));
});

test("not dates: times alone, decimals, version numbers, prices", () => {
  assert.equal(at("Ξεκινάμε 10.30"), null);
  assert.equal(at("Χρειάζεται 1.5 ώρα, έκδοση 2.10.3"), null);
  assert.deepEqual(at("Εγγραφή έως 29/12, κόστος 12.50 €").start, day(2026, 12, 29));
  assert.deepEqual(at("Εγγραφή έως 29/12, κόστος 12.50 EUR").start, day(2026, 12, 29));
});

test("words that only look like months are not dates", () => {
  assert.equal(at("Η Μαρία έχει 2 μαιλ και δέκα ΠΜΣ"), null);
});

test("nothing found gives null", () => {
  assert.equal(at("Ευχαριστώ πολύ!"), null);
  assert.equal(at(""), null);
});

// Time zones: the result is in UTC (utc: true); the event window shows it in the user's zone.
const utc = (year, month, d, hour, minute) => ({ year, month, day: d, hour, minute, utc: true });

test("time zones by name follow daylight saving time", () => {
  const winter = at("Webinar 29/12/2026 at 15:00 UK time");
  assert.deepEqual(winter.start, utc(2026, 12, 29, 15, 0)); // London is UTC+0 in winter
  assert.equal(winter.zone, "Europe/London");
  assert.equal(winter.text, "29/12/2026 at 15:00 UK time");
  assert.deepEqual(at("Σεμινάριο 30/6/2027 στις 15:00 CET").start, utc(2027, 6, 30, 13, 0)); // CEST in summer
  assert.deepEqual(at("Jan 5, 2027 at 9am EST").start, utc(2027, 1, 5, 14, 0));
  assert.deepEqual(at("Τρίτη 29/12 στις 18:00 ώρα Ελλάδος").start, utc(2026, 12, 29, 16, 0));
  assert.deepEqual(at("29/12 10:00 (Central European Standard Time)").start, utc(2026, 12, 29, 9, 0));
});

test("fixed offsets: GMT+2, UTC−5, (UTC+02:00); GMT and UTC alone are UTC", () => {
  assert.deepEqual(at("29/12/2026 10:00 (GMT+2)").start, utc(2026, 12, 29, 8, 0));
  assert.deepEqual(at("29/12/2026 10:00 (UTC+02:00) Athens, Bucharest").start, utc(2026, 12, 29, 8, 0));
  assert.deepEqual(at("29/12 at 10:00 GMT").start, utc(2026, 12, 29, 10, 0));
  const range = at("Call 29/12 14:00-15:30 UTC−5");
  assert.deepEqual(range.start, utc(2026, 12, 29, 19, 0));
  assert.deepEqual(range.end, utc(2026, 12, 29, 20, 30));
  assert.equal(range.zone, "UTC−5");
});

test("Zoom's 'PM Athens' and IANA names", () => {
  assert.deepEqual(at("Time: Dec 30, 2026 03:00 PM Athens").start, utc(2026, 12, 30, 13, 0));
  assert.deepEqual(at("30/12/2026 09:30 Europe/London").start, utc(2026, 12, 30, 9, 30));
});

test("converting can move the day", () => {
  assert.deepEqual(at("30/12/2026 01:00 GMT+3").start, utc(2026, 12, 29, 22, 0));
});

test("no zone, a zone on another line, or no time: local time as before", () => {
  assert.deepEqual(at("29/12 στις 10:00").start, day(2026, 12, 29, 10, 0));
  assert.deepEqual(at("29/12 στις 10:00\nCET").start, day(2026, 12, 29, 10, 0));
  const allDay = at("29/12 CET");
  assert.deepEqual(allDay.start, day(2026, 12, 29));
  assert.equal(allDay.zone, undefined);
  // lower-case "et" in a sentence is not Eastern Time
  assert.deepEqual(at("29/12 at 10:00 et al.").start, day(2026, 12, 29, 10, 0));
});

test("stripQuoted drops replies: > lines and everything after a reply header", () => {
  const body = "Ναι, εντάξει.\n\nOn Mon, Dec 21, 2026 at 9:00 AM Someone <a@b.gr> wrote:\n> meeting 24/12 at 10:00";
  assert.equal(stripQuoted(body).trim(), "Ναι, εντάξει.");
  assert.equal(at(stripQuoted(body)), null);
  const greek = "ΟΚ\nΣτις Δευ, 21 Δεκ 2026 στις 9:00 π.μ., Κάποιος <a@b.gr>\nέγραψε:\n> 24/12";
  assert.equal(stripQuoted(greek).trim(), "ΟΚ");
  const outlook = "Thanks\n\nFrom: Someone <a@b.gr>\nSent: Monday, December 21, 2026 8:00 AM\nTo: me\nSubject: x\n\nOld text 24/12";
  assert.equal(stripQuoted(outlook).trim(), "Thanks");
});

test("stripQuoted keeps a forwarded email's content but drops its Sent/Date lines", () => {
  const fwd = "FYI\n\nFrom: Org <o@x.gr>\nSent: Monday, December 21, 2026 8:00 AM\nSubject: Event\n\nThe event is on 29/12 at 18:00.";
  const kept = stripQuoted(fwd, { forwarded: true });
  assert.match(kept, /29\/12 at 18:00/);
  assert.doesNotMatch(kept, /Sent:/);
  assert.deepEqual(at(kept).start, day(2026, 12, 29, 18, 0));
});
