// SPDX-License-Identifier: GPL-2.0-or-later
// The values a provider's reading may take, as [lowest, highest]. Anything
// outside is a fault in the data, not weather, and the reading is dropped.

export const PLAUSIBLE = {
  tempC: [-100, 70],
  /** Wind chill and heat index reach further than the air temperature. */
  feelsC: [-130, 100],
  windKmh: [0, 500],
  degrees: [0, 360],
  percent: [0, 100],
  visibilityM: [0, 200_000],
  snowDepthM: [0, 20],
  /** In millimetres over the reporting interval. */
  precipitationMm: [0, 1000],
} as const;
