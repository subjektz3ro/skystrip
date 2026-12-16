# WeatherStrip privacy

WeatherStrip runs entirely on your BUSY Bar. It has no account, no analytics, no
advertising and no server of its own. Its author receives nothing from your bar.

## What is stored on the bar

In the bar's per-app storage, and nowhere else:

- one place: its name and coordinates and, where known, its ZIP, country and
  time zone;
- your display preferences (units, clock format, text color, holidays);
- the scene you last chose;
- one tree-stage cache: the last confirmed stage, its local date and the
  associated coordinates rounded to four decimal places. It is written
  automatically only when the stage, place or growing cycle changes;
- the snow lying at your place: its depth, the time it was saved and the same
  rounded coordinates, so a restart draws it at once. It is written only when
  the depth changes by a millimetre or more, and ignored after seven days.

Settings → Reset setup erases all of it.

## What is asked of the bar

When a request fails, WeatherStrip asks the bar whether it is on Wi-Fi, to say
whether the bar's Wi-Fi or the internet is to blame, and while the bar is off
Wi-Fi it asks again once a minute. The bar's answer also names the network and
the bar's address; WeatherStrip keeps only whether the bar is connected, and
stores, logs and shows none of the rest.

## What is sent, and to whom

WeatherStrip contacts these services directly from the bar. Each sees the bar's
public IP address and applies its own privacy policy.

- **Open-Meteo** ([terms](https://open-meteo.com/en/terms)): the saved
  coordinates, every 15 minutes while the scene, report or tutorial is open, and
  sooner after a failed request. Outside the tropics, the same coordinates also
  go to `historical-forecast-api.open-meteo.com` for 400 completed days of mean
  temperature, to choose the tree artwork. This runs as a separate background
  job after weather and any due warning check, on launch or a location change,
  then once per local day while viewing a scene, report or tutorial. A failed
  history request is retried no sooner than six hours later. A saved stage for
  the same place and growing cycle is used while history is unavailable. While
  it is 3 °C or colder at the saved place, the same coordinates also go to
  `api.open-meteo.com` once an hour for the last seven days of hourly
  temperature and snow depth, to tell whether snow the forecast has stopped
  reporting still lies. This runs in the same background job, and a failed
  request is retried no sooner than ten minutes later.
- **US National Weather Service** ([privacy](https://www.weather.gov/privacy)):
  the saved coordinates, to 4 decimal places, every 3 minutes for warnings, and
  to find the nearest station: when the app starts, then once a day, or with
  each weather poll while that lookup fails. The station's latest report is
  asked for every 15 minutes, by its identifier, without coordinates. Only for a
  place in the US or its territories, or one with no recorded country whose
  coordinates fall inside a rough box around them.
- **Open-Meteo geocoding**: the text you type and the country, when you search
  by city.
- **Photon** ([komoot](https://photon.komoot.io/)): the postal code and the
  country, when you search by postal code.
- **BUSY's weather service**: when you choose Automatic location, one request
  signed with the bar's device certificate, with no coordinates. The certificate
  identifies the bar to BUSY, which answers with the approximate location of the
  bar's network address.

Requests to the National Weather Service and Photon carry a `User-Agent` naming
the app, its version and its source repository. Automatic location is optional;
it is never used unless you choose it.

## Changes

This file changes with the app. Its history is in the repository.
