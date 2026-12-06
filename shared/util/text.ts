// SPDX-License-Identifier: GPL-2.0-or-later
// Text the firmware can draw.

/** Anything non-printable, a doubled space, or a space at either end. */
const NEEDS_CLEANING = /[^\x20-\x7e]| {2}|^ | $/;

/** Firmware text is printable ASCII; anything else fails the whole draw. */
export function ascii(value: string): string {
  // Nearly every label is already clean; one test is far cheaper on the bar
  // than three replacements.
  if (!NEEDS_CLEANING.test(value)) return value;
  return value
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// JerryScript has no String.prototype.normalize, so accents are folded by table.
const ACCENTED = [
  "ÀÁÂÃÄÅĀĂĄàáâãäåāăą",
  "ÇĆĈĊČçćĉċč",
  "ÐĎĐðďđ",
  "ÈÉÊËĒĔĖĘĚèéêëēĕėęě",
  "ĞĜĢğĝģ",
  "ĤĦĥħ",
  "ÌÍÎÏĨĪĬĮİìíîïĩīĭįı",
  "Ĵĵ",
  "Ķķ",
  "ĹĻĽŁĺļľł",
  "ÑŃŅŇñńņň",
  "ÒÓÔÕÖØŌŎŐòóôõöøōŏő",
  "ŔŖŘŕŗř",
  "ŚŜŞŠśŝşš",
  "ŢŤŦţťŧ",
  "ÙÚÛÜŨŪŬŮŰŲùúûüũūŭůűų",
  "Ŵŵ",
  "ÝŸŶýÿŷ",
  "ŹŻŽźżž",
];

const PLAIN = "ACDEGHIJKLNORSTUWYZ";

const LIGATURES: [RegExp, string][] = [
  [/ß/g, "ss"],
  [/Æ/g, "Ae"],
  [/æ/g, "ae"],
  [/Œ/g, "Oe"],
  [/œ/g, "oe"],
  [/Þ/g, "Th"],
  [/þ/g, "th"],
];

const ACCENT_GROUPS = ACCENTED.map((group) => new RegExp("[" + group + "]", "g"));

/** Any character outside ASCII. */
const NON_ASCII = /[^ -~\t\n\r]/;

/** `value` with accented Latin letters and ligatures spelt in plain letters, keeping their case. */
export function foldAccents(value: string): string {
  if (!NON_ASCII.test(value)) return value;
  let out = value;
  for (const [pattern, replacement] of LIGATURES) out = out.replace(pattern, replacement);
  for (let i = 0; i < ACCENT_GROUPS.length; i++) {
    out = out.replace(ACCENT_GROUPS[i], (c) => (c === c.toUpperCase() ? PLAIN[i] : PLAIN[i].toLowerCase()));
  }
  return out;
}
