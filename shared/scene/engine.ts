// SPDX-License-Identifier: GPL-2.0-or-later
// Keeps the animated scene on the bar. The firmware plays every frame; this
// module only tells it which packaged animations to play, swaps the small
// clock bitmap between time and temperature, and renews leases.
//
// Like the painter, it sends one request at a time and remembers every
// element that may be on the bar until a draw retiring it has been accepted.
import { MINUTE } from "../util/time.ts";
import { drawBody, LEASE_MS, LEASE_SECONDS, RENEW_MS, retirement } from "../display/channel.ts";
import type { DisplayChannel, Element } from "../display/channel.ts";
import { packagedAsset } from "./catalog.ts";
import type { Asset } from "./catalog.ts";
import { EFFECT_LIGHT, LIGHTNING, METEOR, OWL } from "./effects.ts";
import type { SceneEffect } from "./effects.ts";
import { planScene } from "./plan.ts";
import { clockElement } from "./clock.ts";
import type { SceneInput } from "../model/scene.ts";

export interface SceneProgress {
  /** A scene is playing on the bar. */
  ready: boolean;
  /** A scene has been requested and none is playing yet. */
  building: boolean;
  /** The last update could not be prepared. */
  error: boolean;
  /** The scene on the bar is the one most recently requested. */
  settled: boolean;
}

// The clock shows the time, then the temperature, in a repeating cycle.
const CLOCK_CYCLE_MS = 8000;
const TEMPERATURE_FROM_MS = 5600;
// A shooting star crosses a clear night sky every 20 to 60 minutes.
const METEOR_GAP_MIN_MS = 20 * MINUTE;
const METEOR_GAP_SPREAD_MS = 40 * MINUTE;
// In a thunderstorm lightning strikes every 5 to 20 seconds, and about twice
// as often under a severe storm warning.
const LIGHTNING_GAP_MIN_MS = 5000;
const LIGHTNING_GAP_SPREAD_MS = 15000;
// The owl peeks out for one eight-second sequence every three to six minutes.
const OWL_GAP_MIN_MS = 3 * MINUTE;
const OWL_GAP_SPREAD_MS = 3 * MINUTE;
/** How long a one-off effect's element lives; each is over well within it. */
const EFFECT_SECONDS = 2;

type SceneElement = Extract<Element, { type: "animation" | "xpmbitmap" }>;

/**
 * Layers that play in step: the fireworks and the light they throw on the scene,
 * the campfire and its light, the rain or snow and its lit drops, a lightning
 * strike and its light. When one starts again, the others start with it, or the
 * light falls out of step with what makes it. (The TV plays inside its light.)
 *
 * The bar plays each animation on its own timer, which a resent animation keeps,
 * so a scene's pair starts again in step only when both are created in the same
 * draw. They are created anew under new names, out of sight, while the pair they
 * replace plays on; the draw that shows them retires the old pair.
 */
const IN_STEP: readonly (readonly string[])[] = [
  ["layer-fireworks", "layer-fireworks-glow"],
  ["layer-campfire", "layer-lamplight"],
  ["layer-rain", "layer-lit-precipitation"],
  ["layer-snow", "layer-lit-precipitation"],
  ["layer-lightning", EFFECT_LIGHT.id],
  ["layer-lightning-water", EFFECT_LIGHT.id],
];

/** A layer's planned id, without the number it carries once created anew. */
const layerOf = (id: string) => id.replace(/~\d+$/, "");

/** An element with its wire form, serialized once and reused as its identity. */
interface Layer {
  element: SceneElement;
  json: string;
}

function layer(element: SceneElement): Layer {
  return { element, json: JSON.stringify(element) };
}

type Random = () => number;

function nextMeteor(now: number, random: Random): number {
  return now + METEOR_GAP_MIN_MS + random() * METEOR_GAP_SPREAD_MS;
}

function nextLightning(now: number, severe: boolean, random: Random): number {
  return now + (LIGHTNING_GAP_MIN_MS + random() * LIGHTNING_GAP_SPREAD_MS) / (severe ? 2 : 1);
}

function nextOwl(now: number, random: Random): number {
  return now + OWL_GAP_MIN_MS + random() * OWL_GAP_SPREAD_MS;
}

export class SceneEngine {
  private appId: string;
  private channel: DisplayChannel;
  private change: (progress: SceneProgress) => void;
  private log: (error: unknown) => void;
  /** Picks effect variants and the gaps between effects. */
  private random: Random;

  /** Weather and clock input; null for precomposed art or an empty display. */
  private input: SceneInput | null = null;
  private layers: Layer[] = [];
  /** Tracks changed scenes and the invisible-to-visible handoff across in-flight draws. */
  private version = 0;
  private ready = false;
  private settled = false;
  private paused = true;
  private stopped = false;

  /** Every element that may be on the bar. */
  private known = new Map<string, Element>();
  /** What the bar accepted for each element, and when. */
  private ack = new Map<string, { json: string; at: number }>();
  /** Elements to retire at the next opportunity. */
  private removal = new Map<string, Element>();
  /** The retirements last handed to the painter, awaiting its confirmation. */
  private handoff: Element[] = [];
  /** How many times each layer has been created anew under a new name. */
  private renamed = new Map<string, number>();
  /** By layer: the element that plays on until its replacement, created anew, is shown. */
  private outgoing = new Map<string, Layer>();

  private flight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private origin = Date.now();
  private meteorDue: number;
  private owlDue: number;
  private lightningDue = 0;
  /** The one-off effect now playing, if any: its layer, then the light it throws. */
  private effect: { eligible: SceneEffect["eligible"]; layers: Layer[]; until: number } | null = null;

  constructor(
    application: string,
    channel: DisplayChannel,
    change: (progress: SceneProgress) => void,
    logError: (error: unknown) => void,
    random: Random = Math.random,
  ) {
    this.random = random;
    this.meteorDue = nextMeteor(Date.now(), random);
    this.owlDue = nextOwl(Date.now(), random);
    this.appId = application;
    this.channel = channel;
    this.change = change;
    this.log = logError;
  }

  /** Shows computed scenery or one precomposed bank, as soon as the channel is free. */
  request(input: SceneInput | Asset): void {
    if (this.stopped) return;
    try {
      const prebuilt = "path" in input;
      const layers = prebuilt ? [{ id: "layer-preview", ...input, z: 0 }] : planScene(input).layers;
      this.input = prebuilt ? null : input;
      this.version++;
      this.settled = false;
      const next = layers.map((planned) => {
        const renamed = this.renamed.get(planned.id);
        return layer({
          id: renamed ? `${planned.id}~${renamed}` : planned.id,
          type: "animation",
          path: planned.path,
          section: planned.section,
          x: 0,
          y: 0,
          z_index: planned.z,
          loop: true,
          timeout: LEASE_SECONDS,
        });
      });
      this.layers = this.startTogether(this.layers, next);
      if (this.effect && (!this.input || !this.effect.eligible(this.input))) this.endEffect();
      this.cancelTimer();
      this.notify();
      this.schedule();
    } catch (error) {
      this.log(error);
      this.notify(true);
    }
  }

  /**
   * Gives every layer of a pair that must start again a new name, so the bar
   * creates them together: when one of them appears or changes while another is
   * already on the bar, which would keep its own timer if sent again. What is
   * on the bar meanwhile plays on until they are shown.
   */
  private startTogether(before: Layer[], next: Layer[]): Layer[] {
    const was = new Map(before.map((item) => [layerOf(item.element.id), item]));
    const restart = new Set<string>();
    for (const group of IN_STEP) {
      const members = next.filter((item) => group.includes(layerOf(item.element.id)));
      if (members.length < 2) continue;
      const changed = members.some((item) => was.get(layerOf(item.element.id))?.json !== item.json);
      const onBar = members.some((item) => this.known.has(item.element.id));
      if (changed && onBar) {
        for (const item of members) restart.add(layerOf(item.element.id));
      }
    }
    return next.map((item) => {
      const id = layerOf(item.element.id);
      if (!restart.has(id)) return item;
      const old = was.get(id);
      // Keep what shows now: the previous element if the bar took it, else any still playing on.
      if (old && this.ack.get(old.element.id)?.json === old.json) this.outgoing.set(id, old);
      const count = (this.renamed.get(id) ?? 0) + 1;
      this.renamed.set(id, count);
      return layer({ ...item.element, id: `${id}~${count}` });
    });
  }

  /** The elements playing on until the pair that replaces them is on the bar. */
  private playingOn(): Layer[] {
    const kept: Layer[] = [];
    for (const [id, old] of this.outgoing) {
      const replacement = this.layers.find((item) => layerOf(item.element.id) === id);
      if (replacement && replacement.element.id !== old.element.id && !this.ack.has(replacement.element.id)) {
        kept.push(old);
      }
    }
    return kept;
  }

  /** Stops showing a scene; its layers are retired with the next draw. */
  invalidate(): void {
    this.version++;
    this.input = null;
    this.layers = [];
    this.outgoing.clear();
    this.ready = false;
    this.settled = false;
    this.cancelTimer();
    this.endEffect();
    for (const [id, element] of this.known) this.removal.set(id, element);
    this.notify();
  }

  /** While paused (something covers the scene) nothing is sent. */
  pause(paused: boolean): void {
    if (this.stopped) return;
    const resumed = this.paused && !paused;
    this.paused = paused;
    if (paused) {
      this.cancelTimer();
      this.endEffect();
    } else if (resumed) {
      this.schedule();
    }
  }

  /** Called once a second, and whenever the display channel becomes free. */
  tick(now: number): void {
    if (this.stopped) return;
    if (this.effect && now >= this.effect.until) this.endEffect();
    if (!this.paused && this.input) {
      if (now >= this.meteorDue) {
        this.meteorDue = nextMeteor(now, this.random);
        this.meteor();
      }
      if (LIGHTNING.eligible(this.input) && now >= this.lightningDue) {
        this.lightningDue = nextLightning(now, this.input.weather.severe, this.random);
        this.lightning();
      }
      if (now >= this.owlDue) {
        this.owlDue = nextOwl(now, this.random);
        this.play(OWL);
      }
    }
    this.schedule();
  }

  /** Plays one shooting star if the sky allows it. Returns whether it started. */
  meteor(): boolean {
    return this.play(METEOR);
  }

  /** Plays one lightning strike if there is a thunderstorm. Returns whether it started. */
  lightning(): boolean {
    return this.play(LIGHTNING);
  }

  /** Plays one of the effect's variants for this scene, picked at random. */
  private play(spec: SceneEffect): boolean {
    if (!this.input || this.paused || this.stopped || this.effect || !spec.eligible(this.input)) return false;
    const { id, variants, z } = spec.stage(this.input);
    const seconds = spec.seconds ?? EFFECT_SECONDS;
    const variant = variants[Math.floor(this.random() * variants.length)];
    const once = { type: "animation", x: 0, y: 0, loop: false, timeout: seconds } as const;
    const layers = [layer({ id, ...once, z_index: z, ...packagedAsset(spec.kind, [variant]), opacity: spec.opacity })];
    const light = spec.light?.(this.input, variant);
    if (light) layers.push(layer({ id: EFFECT_LIGHT.id, ...once, z_index: EFFECT_LIGHT.z, ...light.asset }));
    // A retirement still queued for these ids belongs to the previous play.
    for (const item of layers) this.removal.delete(item.element.id);
    this.effect = { eligible: spec.eligible, layers, until: Date.now() + seconds * 1000 };
    this.cancelTimer();
    this.schedule();
    return true;
  }

  /**
   * Elements to retire, for the painter to include in its own draw: a UI
   * that covers the scene must take interrupted effects down with it.
   */
  retirements(): Element[] {
    this.handoff = [...this.removal.values()];
    return this.handoff.map(retirement);
  }

  /** The painter's draw carrying `retirements()` was accepted. */
  retired(): void {
    for (const element of this.handoff) {
      // Skip anything that was queued again while the draw was in flight.
      if (this.removal.get(element.id) !== element) continue;
      this.removal.delete(element.id);
      this.known.delete(element.id);
      this.ack.delete(element.id);
    }
    this.handoff = [];
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.cancelTimer();
    this.input = null;
    this.effect = null;
    await this.flight;
  }

  private notify(error = false): void {
    this.change({ ready: this.ready, building: !!this.layers.length && !this.ready, error, settled: this.settled });
  }

  private cancelTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private endEffect(): void {
    if (!this.effect) return;
    for (const { element } of this.effect.layers) {
      this.removal.set(element.id, element);
      // Its lease has run out on the bar, so the same effect drawn again is new
      // to it: forgetting the acknowledgement lets an identical replay be sent.
      this.ack.delete(element.id);
    }
    this.effect = null;
  }

  private showTemp(now: number): boolean {
    return (now - this.origin) % CLOCK_CYCLE_MS >= TEMPERATURE_FROM_MS;
  }

  /** Milliseconds until the clock next swaps between time and temperature. */
  private clockDelay(now: number): number {
    const phase = (now - this.origin) % CLOCK_CYCLE_MS;
    return Math.max(1, (phase < TEMPERATURE_FROM_MS ? TEMPERATURE_FROM_MS : CLOCK_CYCLE_MS) - phase);
  }

  private schedule(delay = 0): void {
    if (this.stopped || this.paused || !this.layers.length || this.flight || this.timer !== null) return;
    // While the channel is busy or backing off, the next tick tries again.
    if (!this.channel.available()) return;
    const engine = this;
    this.timer = setTimeout(() => {
      engine.timer = null;
      const flushed = engine.version;
      engine.flight = engine
        .flush()
        .catch((error) => {
          engine.log(error);
          engine.notify(true);
        })
        .finally(() => {
          engine.flight = null;
          if (engine.stopped || engine.paused || !engine.layers.length) return;
          // A newer scene arrived, or an effect started, while the draw was
          // in flight: send it now. An effect cannot wait for the next clock
          // change, which may be seconds away and outlast it.
          if (engine.version !== flushed || engine.effectDue()) engine.schedule();
          else engine.schedule(engine.clockDelay(Date.now()));
        });
    }, delay);
  }

  /** Whether the playing effect has yet to be accepted by the bar. */
  private effectDue(): boolean {
    return !!this.effect?.layers.some((item) => this.ack.get(item.element.id)?.json !== item.json);
  }

  /** Marks the requested scene as the one on the bar. */
  private settle(): void {
    if (this.ready && this.settled) return;
    this.ready = true;
    this.settled = true;
    this.notify();
  }

  private async flush(): Promise<void> {
    if (this.stopped || this.paused || !this.layers.length || !this.channel.available()) return;
    const now = Date.now();
    const version = this.version;
    if (this.effect && now >= this.effect.until) this.endEffect();

    const wanted = this.layers.slice();
    if (this.input) {
      wanted.push(layer(clockElement(this.input, now, this.showTemp(now))));
    }
    if (this.effect) wanted.push(...this.effect.layers);
    const playingOn = this.playingOn();
    wanted.push(...playingOn);
    const ids = wanted.map((item) => item.element.id);
    // Retire from everything that may be on the bar, not only what was last
    // acknowledged: a draw whose reply was lost may still have landed.
    const removed = [...this.known.values()].filter((element) => !ids.includes(element.id));
    // Firmware appends new widgets above the cover, then sorts the whole
    // batch by z. Create unconfirmed or expired widgets invisibly first;
    // only an accepted draw proves they exist at their assigned depth.
    let staging = false;
    const shown = wanted.map((item) => {
      const last = this.ack.get(item.element.id);
      if (last && now - last.at < LEASE_MS) return item;
      staging = true;
      this.ready = false;
      return layer({ ...item.element, opacity: 0 });
    });
    const changed = shown.filter((item) => {
      const last = this.ack.get(item.element.id);
      return !last || last.json !== item.json || now - last.at >= RENEW_MS;
    });
    // Re-sending a running animation restarts it unless the firmware is
    // told to finish the current loop first. A changed or expired one must
    // switch at once. (The firmware holds one pending section, not a queue.)
    const renews = (item: Layer) => {
      const last = this.ack.get(item.element.id);
      return item.element.type === "animation" && last?.json === item.json && now - last.at < LEASE_MS;
    };
    const together = new Set<string>();
    const inGroup = (group: readonly string[], item: Layer) =>
      group.includes(layerOf(item.element.id)) && !playingOn.some((old) => old.element.id === item.element.id);
    for (const group of IN_STEP) {
      if (!changed.some((item) => inGroup(group, item) && !renews(item))) continue;
      for (const item of shown) {
        if (!inGroup(group, item)) continue;
        together.add(item.element.id);
        if (!changed.includes(item)) changed.push(item);
      }
    }
    if (!changed.length && !removed.length) {
      this.settle();
      return;
    }

    // The firmware applies a draw element by element, and each new animation
    // starts its own timer as it is applied: the layers of a pair go side by side.
    const sent: Layer[] = [];
    for (const item of changed) {
      if (sent.includes(item)) continue;
      sent.push(item);
      for (const group of IN_STEP) {
        if (!inGroup(group, item)) continue;
        for (const other of changed) if (inGroup(group, other) && !sent.includes(other)) sent.push(other);
      }
    }
    // A pair created out of sight is shown as it plays: starting each again in
    // turn could part them by a frame.
    const reveals = (item: Layer) =>
      item.element.type === "animation" &&
      item.element.loop === true &&
      IN_STEP.some((group) => inGroup(group, item)) &&
      this.ack.get(item.element.id)?.json === layer({ ...item.element, opacity: 0 }).json;

    // An element whose replacement this draw shows is retired after it, so the
    // layer never leaves the display; other retirements go first.
    const showing = new Set(wanted.map((item) => layerOf(item.element.id)));
    const replaced = (element: Element) => showing.has(layerOf(element.id));
    const parts = removed.filter((element) => !replaced(element)).map((element) => JSON.stringify(retirement(element)));
    for (const item of sent) {
      const renewal = (renews(item) && !together.has(item.element.id)) || reveals(item);
      // The flag is spliced into the cached JSON text rather than re-serialising the element.
      parts.push(renewal ? item.json.slice(0, -1) + ',"await_previous_end":true}' : item.json);
    }
    for (const element of removed.filter(replaced)) parts.push(JSON.stringify(retirement(element)));
    for (const item of changed) {
      this.known.set(item.element.id, item.element);
      // If this draw fails it may still have replaced what the bar had, so
      // the earlier acknowledgement no longer describes the display.
      this.ack.delete(item.element.id);
    }

    const body = drawBody(this.appId, parts);
    if (!(await this.channel.draw(body))) return;

    for (const element of removed) {
      this.known.delete(element.id);
      this.ack.delete(element.id);
      this.removal.delete(element.id);
      if (this.outgoing.get(layerOf(element.id))?.element.id === element.id) this.outgoing.delete(layerOf(element.id));
    }
    for (const item of changed) {
      this.ack.set(item.element.id, { json: item.json, at: now });
      if (version === this.version) this.removal.delete(item.element.id);
    }
    if (version === this.version && this.layers.length) {
      // The revision check schedules the visible pass immediately. Never
      // report a scene settled while its new widgets are still invisible.
      if (staging) this.version++;
      else this.settle();
    }
  }
}
