// SPDX-License-Identifier: GPL-2.0-or-later
// A saved or candidate place.

export interface Place {
  /** A US ZIP when the place was found by one, otherwise empty. */
  zip: string;
  name: string;
  lat: number;
  lon: number;
  country?: string;
  timezone?: string;
}

/** Whether a latitude and longitude, in degrees, name a point on the globe. */
export function onGlobe(lat: number, lon: number): boolean {
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export const ZIP_DIGITS = 5;
/** Where the ZIP editor starts when there is no ZIP: all zeros, which is never a real one. */
export const BLANK_ZIP = "0".repeat(ZIP_DIGITS);

export function validZip(value: string): boolean {
  return value.length === ZIP_DIGITS && /^\d+$/.test(value) && value !== BLANK_ZIP;
}
