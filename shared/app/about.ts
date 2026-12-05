// SPDX-License-Identifier: GPL-2.0-or-later
// The About pages: the app itself, then a credit for each data source.
import { APP_NAME, SOURCE_URL, VERSION } from "../util/identity.ts";

// Both displays show the selected page; every page has the same widget geometry.
export const ABOUT_PAGES = [
  {
    title: APP_NAME.toUpperCase(),
    summary: "v" + VERSION,
    lines: [
      APP_NAME + " " + VERSION,
      "Live weather scenes",
      "Original pixel artwork",
      "GPL-3.0-or-later",
      SOURCE_URL.replace("https://", ""),
    ],
  },
  {
    title: "WEATHER",
    summary: "Open-Meteo.com",
    lines: [
      "WEATHER DATA",
      "Open-Meteo.com",
      "CC BY 4.0; scenes derived",
      "creativecommons.org/licenses/by/4.0/",
      "Weather guides scene details",
    ],
  },
  {
    title: "US ALERTS",
    summary: "weather.gov",
    lines: [
      "OBSERVATIONS & ALERTS",
      "US National Weather Service",
      "Public US Government data",
      "weather.gov",
      "US and territories only",
    ],
  },
  {
    title: "LOCATION",
    summary: "Photon/GeoNames",
    lines: [
      "LOCATION DATA",
      "City: Open-Meteo / GeoNames",
      "GeoNames: CC BY 4.0",
      "Postal: Photon / OSM (ODbL)",
      "openstreetmap.org/copyright",
    ],
  },
];
