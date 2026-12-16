# Review checks

`npm run check` establishes correctness in Node. It cannot show how the app
behaves on the bar: JerryScript is far slower than Node, and timings from Node
tests or fake clocks do not carry over. Changes to startup, response parsing,
bulk processing, input, drawing, timers or storage also need a run on a bar, or
in the BUSY Bar emulator for behaviour that does not depend on timing. See
[DESIGN.md](DESIGN.md) for the firmware behaviour the code relies on.

## On the bar

1. Trace the path from an input to its visible result, including synchronous
   work before and between awaits, the serial job queue, display-channel
   contention, pending gestures and retries. A received input event is not a
   visible result.
2. Measure from the input to the changed frame, captured from the screen rather
   than inferred from outgoing draws. Record first and later latency, the
   longest synchronous callback and, where possible, peak heap. Compare before
   and after with the same build, fixtures and method.
3. Try Settings, the forecast and Back while weather is loading, history is
   being processed, a scene is being prepared and a request is being retried.
   Each action should take effect once and not replay after loading.
4. Separate the firmware's launch, before the script's first statement, from the
   app's own startup.
5. Feed the largest accepted response, tiny and large chunks, non-ASCII text,
   truncated data and repeated failures. Per-byte work that is instant in Node
   can block input for seconds on the bar, so `test/util/stream.test.ts` counts
   the slow operations (character reads, conversions, iterator steps) instead of
   timing them.
6. Take the bar off Wi-Fi and put it back. Off Wi-Fi, the scene's rear names the
   problem ("No Wi-Fi: weather Nm old") after the next failed poll, and NO WI-FI
   shows on the front once there is no reading to draw; a location lookup shows
   NO WI-FI too. Back on Wi-Fi, the scene returns within about a minute of the
   bar rejoining. Check the log for anything beyond the expected DNS errors.
7. Restart the bar with WeatherStrip running. The front may show JOINING WI-FI
   while the bar joins its network; time the restart to the scene, and check
   that NO WI-FI does not show on a bar that is joining.

Report measured values with sample counts and the worst case. A reproducible
input stall is a defect even when every test passes.

## Every screen and every control

Derive the screens from the mode handlers and the view. For each state, check
what turning, pressing the wheel, Start and Back do, and which cue the front
shows. Cover complete routes:

| Route              | Variants                                                                                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome and setup  | Location method, unchosen/chosen country, character entry, search-ready, searching, no matches, multiple matches, ZIP digits, location confirmation, every preference, final review, save failure, tutorial offer |
| Settings           | Every item and submenu, browse/edit, changed/unchanged draft, save failure, About pages, Reset confirmation, the whole wizard after Reset                                                                         |
| Tutorial           | Each lesson, viewing pause, report pages, wrong input, exit Yes/No, the closed report's result before the welcome card, completion, live weather ready/unavailable                                                |
| Weather and scenes | Live, forecast, first/next report page, demos, scene changes, loading/retry, missing/expired weather                                                                                                              |
| Interruptions      | Warning arrival/acknowledgement, display rejection/lost reply, pending gestures, leaving while a request is outstanding, quit                                                                                     |

Check that:

- The front alone supports every workflow: next actions, readiness, errors and
  exits never depend on the rear. Review the front and rear renders separately.
- The handoffs work, not only the cues: one to two search characters, deleting
  below the minimum, finishing an edit to saving, a failure to its retry, and
  the tutorial's last report to the welcome card to live weather.
- A press does what the front says it does. A control is never taught where it
  does something else, which is why the tutorial has no Settings card.
- Turning and pressing have distinct cues, unavailable controls are not shown,
  and Back cues mark real exits only.
- Instructions describe the result in plain words, and sample weather is
  labelled as a demo.
- Long labels, scrolling text, errors and every setting fit the 72×16 front and
  160×80 rear in the native fonts, with clear space around the cues.
- Native loops renew without jumps or extra timers. A static screenshot does not
  show motion, double-press timing or transitions.
- Tests drive the input handlers and assert both the result and the cue.

## Correctness

- Trace failure paths: display leases and lost replies, scene transitions, job
  cancellation, timeouts and backoff, warning deadlines and acknowledgement,
  local time and daylight saving, old or corrupt settings, and quitting. Check
  repeated cycles for listener, timer, queue and memory growth.
- Keep the layer order and the pure screen builders.
- Check each new test with a mutation: undo the behaviour it protects and
  confirm that it fails.
- Run the full check and note the change in `scriptBytes`; the script is close
  to its limit.
- Import generated assets through `tools/sync_assets.py`; never edit their
  bytes.
- Use public places as fixtures, and never reset someone's bar for a
  walkthrough.
