// SPDX-License-Identifier: GPL-2.0-or-later
// The app's identity, from its manifest, and how it names itself to the
// services that ask clients to.
import manifest from "../../src/appmeta/manifest.json" with { type: "json" };

export const APP_ID = manifest.id;
export const APP_NAME = manifest.name;
export const VERSION = manifest.version;
export const SOURCE_URL = "https://github.com/subjektz3ro/weatherstrip";
export const USER_AGENT = `${APP_NAME}/${VERSION} (+${SOURCE_URL})`;
