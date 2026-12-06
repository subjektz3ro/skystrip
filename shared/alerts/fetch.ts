// SPDX-License-Identifier: GPL-2.0-or-later
// Fetches the warnings in force at a place. A failed or superseded request
// never publishes a partial or all-clear snapshot.
import { CapCandidates } from "./cap-state.ts";
import { projectCap } from "./cap-stream.ts";
import { NWS, NWS_HEADERS, nwsCovers, pointKey } from "../weather/nws.ts";
import type { Place } from "../model/place.ts";
import { discardBody } from "../util/stream.ts";

/**
 * Active severe warnings for `place`. They come from the US National Weather
 * Service, which answers only for points in the US and its territories, so a
 * place it cannot cover is never asked about and never has any.
 */
export async function fetchAlerts(place: Place, valid: () => boolean): Promise<CapCandidates> {
  if (!nwsCovers(place)) return new CapCandidates();
  const response = await fetch(
    NWS +
      "/alerts/active?point=" +
      pointKey(place) +
      "&status=actual&message_type=alert,update&severity=Severe,Extreme",
    { headers: NWS_HEADERS },
  );
  if (!response.ok || !valid()) {
    await discardBody(response);
    throw new Error("NWS alerts unavailable (" + response.status + ")");
  }
  const candidates = new CapCandidates();
  await projectCap(response, (feature) => candidates.offer(feature, Date.now()), valid);
  if (!valid()) throw new Error("CAP request superseded");
  return candidates;
}
