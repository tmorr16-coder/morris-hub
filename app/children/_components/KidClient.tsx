"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

// A six-year-old's screen.
//
// Rules it is built on: one thing at a time, letters big enough to read from
// a lap, the app says everything out loud, every success gets a star, and
// there is nothing to get lost in. A small "Grown-ups" link at the bottom is
// the only way out, and it goes back to the parents' workspace.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { pickBestVoice } from "@/lib/tts-voices";
import type { CloudVoice } from "@/lib/buddy-voice";
import Workbook from "./Workbook";
import MyPath from "./MyPath";
import type { PathSummary } from "../_lib/path/mastery";
import type { PathSubject } from "../_lib/path/types";
import { heardAsNumbers } from "../_lib/workbook";
import type { ChildTask } from "../_lib/learning";
import { completeTask, markWordPracticed } from "../_lib/learning-actions";
import { Confetti, Icon, JobRow, LevelBar, Mascot, Night, SoundButton, StepDots, Stars, Tile, levelFor, type IconName, type Mood } from "./KidUi";

interface Props {
  childId: string;
  name: string;
  gradeLabel: string | null;
  tasks: ChildTask[];
  exercises: { id: string; title: string; steps: string | null; minutes: number | null }[];
  spelling: { weekId: string; words: string[]; sightWords: string[]; pattern: string | null } | null;
  stars: { total: number; week: number };
  /** "buddy" opens straight into the tutor. The link is bookmarkable, so the
      iPad can have Buddy on its home screen and never show this menu at all. */
  openTo?: "home" | "buddy";
  /** Buddy's own voices on this deployment (MAI-Voice when set up), best first.
      Empty means the device voice only. */
  cloudVoices?: CloudVoice[];
  /** On the child's own iPad (/kid): no links into the grown-ups' pages,
      which would only ask for an account the iPad does not have. */
  kidMode?: boolean;
  /** Days in a row with a finished job, counting today or yesterday as the latest. */
  streak?: number;
  /** His own path in math and reading. Null leaves it off the screen. */
  path?: PathSummary[] | null;
}

type View = { kind: "home" } | { kind: "task"; task: ChildTask } | { kind: "practice" } | { kind: "path"; subject: PathSubject } | { kind: "workbook"; mode?: "mixed" | "math"; taskId?: string } | { kind: "tutor"; starter?: string; mode?: BuddyMode };

/** Things to do with Buddy. One tap starts each; nothing to type or read first. */
/** What Buddy and the child are doing right now. Sent with every message so the right rules apply. */
type BuddyMode = "open" | "math" | "verse" | "story" | "facts" | "job";
interface Activity { icon: IconName; label: string; prompt: string; lead: string; tone: string; mode: BuddyMode }
function activitiesFor(hasWords: boolean): Activity[] {
  return [
    ...(hasWords ? [
      { icon: "book" as IconName, label: "Silly story", mode: "story" as BuddyMode, prompt: "Tell me a silly story with my spelling words.", lead: "Story time!", tone: "lilac" },
    ] : []),
    { icon: "numbers", label: "Math game", mode: "math", prompt: "Let's play a math game. Give me one problem at a time.", lead: "Math game!", tone: "teal" },
    { icon: "scroll", label: "My verse", mode: "verse", prompt: "Help me learn my memory verse, a little bit at a time.", lead: "Let's learn your verse!", tone: "rose" },
    { icon: "paw", label: "Animal facts", mode: "facts", prompt: "Tell me one amazing animal fact, then ask me a question about it.", lead: "Animal facts!", tone: "mint" },
  ];
}

const TASK_ICON: Record<string, IconName> = { exercise: "pencil", spelling: "letters", reading: "book", custom: "star" };
const PRAISE = ["Yes!", "You got it!", "Super!", "Great job!", "Wow!", "Nice work!"];

/**
 * Read aloud with the platform voice.
 *
 * The voice and speed chosen under Bible → Settings are saved through
 * /api/tts-prefs, the single source of truth for read-aloud everywhere in the
 * app. The first version ranked the device's voices on its own and picked the
 * top one, which on the phone was not the one the family had chosen and
 * sounded it. Now: the saved voice when the device has it, the best-ranked
 * voice only until the preference arrives or when it is missing.
 */
// Renamed when Buddy moved to MAI-Voice, so a voice picked before then does not
// keep an iPad on the old one. Picking again still sticks.
const BUDDY_VOICE_KEY = "buddy-voice-mai";
const BUDDY_RATE_KEY = "buddy-rate";

/**
 * A warm adult voice a child likes, from what this device has. Apple's
 * neural voices in a natural register first — Ava, Zoe, Joelle, Noelle, then
 * Evan, Nathan, Aaron — Premium over Enhanced, then whatever ranks best.
 * Never a classic or sound-effect voice, though both are still offered below.
 */
const KID_FRIENDLY = ["Ava", "Zoe", "Samantha", "Allison", "Joelle", "Noelle", "Nicky", "Evan", "Nathan", "Aaron", "Tom", "Susan"];

/**
 * Sound effects, not voices. Zarvox is a robot, Bells sings the sentence,
 * Bubbles gargles it. Nothing here can read a spelling word to a child, so
 * they are the only names dropped outright.
 */
const NOVELTY = /compact|eloquence|bahh|bells|boing|bubbles|cellos|deranged|good news|bad news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|hysterical|pipe|deity|diety/i;

/**
 * Apple's classic speech voices — Fred was the Mac's default for years, and
 * Junior, Kathy, Ralph, Albert, Bruce, Agnes and Victoria are its siblings.
 * They are thin next to the neural voices, so they sort to the bottom of the
 * list and are never chosen automatically, but a grown-up asking for Fred
 * should find Fred. They exist on macOS; an iPad or iPhone does not ship them.
 */
const CLASSIC = /\b(fred|junior|kathy|ralph|albert|bruce|agnes|victoria|princess)\b/i;

/** Every real English voice on this device: only the sound-effect voices are dropped. */
function englishVoices(all: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const lang = (v: SpeechSynthesisVoice) => (v.lang || "").replace("_", "-");
  const quality = (v: SpeechSynthesisVoice) => (/\bpremium\b/i.test(v.name) ? 2 : /\benhanced\b/i.test(v.name) ? 1 : 0);
  return all
    .filter((v) => lang(v).toLowerCase().startsWith("en") && !NOVELTY.test(v.name))
    .sort((a, b) => {
      const us = (lang(b) === "en-US" ? 1 : 0) - (lang(a) === "en-US" ? 1 : 0);
      if (us) return us;
      const cl = (CLASSIC.test(a.name) ? 1 : 0) - (CLASSIC.test(b.name) ? 1 : 0);
      if (cl) return cl;
      const q = quality(b) - quality(a);
      if (q) return q;
      const ka = KID_FRIENDLY.findIndex((n) => new RegExp(`\\b${n}\\b`, "i").test(a.name));
      const kb = KID_FRIENDLY.findIndex((n) => new RegExp(`\\b${n}\\b`, "i").test(b.name));
      return (ka < 0 ? 99 : ka) - (kb < 0 ? 99 : kb) || a.name.localeCompare(b.name);
    });
}

/** The default: the most natural US voice this device has, in a warm adult register. */
function pickKidVoice(all: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const us = englishVoices(all).filter((v) => (v.lang || "").replace("_", "-") === "en-US");
  for (const tier of [/\bpremium\b/i, /\benhanced\b/i]) {
    for (const n of KID_FRIENDLY) {
      const v = us.find((x) => tier.test(x.name) && new RegExp(`\\b${n}\\b`, "i").test(x.name));
      if (v) return v;
    }
  }
  for (const n of KID_FRIENDLY) {
    const v = us.find((x) => new RegExp(`\\b${n}\\b`, "i").test(x.name));
    if (v) return v;
  }
  const natural = englishVoices(all).filter((v) => !CLASSIC.test(v.name));
  return natural.find((v) => (v.lang || "").replace("_", "-") === "en-US") ?? natural[0] ?? us[0] ?? pickBestVoice(all);
}

function readLocal(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

// A tenth of a second of silence, as a WAV. Played once inside a real tap so
// iOS marks the element as user-activated; after that Buddy may speak without
// one, which he must, because most of what he says follows a network round
// trip and the gesture is long gone by the time the audio arrives. It carries
// real samples: an empty data chunk is a decode error on some iOS versions,
// and an element that errored is not an element that played.
let silence: string | null = null;
function silentWav(): string {
  if (silence) return silence;
  const rate = 8000, samples = rate / 10, bytes = 44 + samples * 2;
  const b = new DataView(new ArrayBuffer(bytes));
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); };
  str(0, "RIFF"); b.setUint32(4, bytes - 8, true); str(8, "WAVE");
  str(12, "fmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  str(36, "data"); b.setUint32(40, samples * 2, true);
  let bin = "";
  for (let i = 0; i < bytes; i++) bin += String.fromCharCode(b.getUint8(i));
  silence = `data:audio/wav;base64,${btoa(bin)}`;
  return silence;
}

/** What the grown-up is told when Buddy's own voice cannot be had. */
const CLOUD_TROUBLE: Record<string, string> = {
  billing: "MAI voices are paused: the voice account is out of credits. Until a grown-up tops it up, Buddy uses the device voice below.",
  rate: "MAI voices are catching their breath (too many requests). Buddy is using the device voice for a few minutes.",
  provider: "MAI voices can\u2019t be reached right now. Buddy is using the device voice below.",
};

/** Voices are stored with a prefix saying which kind they are; a bare name is a legacy device choice.
 *  The cloud prefix predates Kokoro and is kept so saved choices survive. */
const CLOUD_PREFIX = "openai:";
const DEVICE_PREFIX = "device:";

// The saved voice, read through an external store. It was an effect that
// copied localStorage into state on mount, which is a second render of the
// whole screen every visit and a warning from React about it. Derived from one
// source instead: the server and the first paint see null, the real value
// arrives without a cascade, and choose() notifies everyone at once.
let voicePref: string | null | undefined;
const voiceListeners = new Set<() => void>();
function readVoicePref(): string | null {
  if (voicePref === undefined) {
    try { voicePref = localStorage.getItem(BUDDY_VOICE_KEY); } catch { voicePref = null; }
  }
  return voicePref;
}
function writeVoicePref(value: string) {
  voicePref = value;
  try { localStorage.setItem(BUDDY_VOICE_KEY, value); } catch { /* private mode */ }
  for (const l of voiceListeners) l();
}
function subscribeVoicePref(cb: () => void): () => void {
  voiceListeners.add(cb);
  return () => { voiceListeners.delete(cb); };
}

function useSpeech(childId: string, voices: CloudVoice[]) {
  const cloudAvailable = voices.length > 0;
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const rateRef = useRef(0.92);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  const [choices, setChoices] = useState<SpeechSynthesisVoice[]>([]);
  const [loading, setLoading] = useState(false);

  // Which cloud voice is in use, or null for "the device". Cloud is the better
  // voice, so it is what you get when it is available and nothing was chosen;
  // picking a device voice sticks.
  const pref = useSyncExternalStore(subscribeVoicePref, readVoicePref, () => null);
  //
  // A device voice only wins when it was chosen from the picker that also
  // offered the cloud voices — stored with the "device:" prefix. A bare name
  // is a choice made before the cloud voices existed, and it was keeping the
  // better voice off every iPad that had ever tried Fred.
  //
  // A saved cloud voice the deployment no longer offers (an OpenAI name after
  // the move to Kokoro) falls through to the best voice it does have.
  const saved = pref?.startsWith(CLOUD_PREFIX) ? pref.slice(CLOUD_PREFIX.length) : null;
  const cloudVoice = !cloudAvailable
    ? null
    : saved
      ? (voices.some((v) => v.id === saved) ? saved : voices[0].id)
      : pref?.startsWith(DEVICE_PREFIX)
        ? null
        : voices[0].id;

  // One element for the life of the screen. A fresh Audio() per phrase would
  // need unlocking per phrase, which iOS will not grant.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const unlockedRef = useRef(false);
  // After the route fails, Buddy goes straight to the device voice for a while
  // rather than paying a round trip to be told no on every sentence. The code
  // is shown to the grown-up, who is the only one who can do anything about it.
  const cloudDownRef = useRef<{ until: number; code: string } | null>(null);
  const [cloudTrouble, setCloudTrouble] = useState<string | null>(null);
  // iOS will not start speech synthesis outside a tap until it has started it
  // inside one. The first phrase after a cloud failure arrives outside a tap,
  // so the tap that asked for it also speaks nothing, once, to open the door.
  const primedRef = useRef(false);
  // Clips already fetched this sitting, by cache key. Buddy repeats himself.
  const clipsRef = useRef<Map<string, string>>(new Map());
  // Bumped on every stop() and every new phrase, so a fetch that lands late
  // cannot start talking over whatever is being said now.
  const genRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const savedRate = parseFloat(readLocal(BUDDY_RATE_KEY) ?? "");
    if (Number.isFinite(savedRate) && savedRate >= 0.5 && savedRate <= 2) rateRef.current = savedRate;
    const apply = () => {
      const all = window.speechSynthesis.getVoices();
      if (all.length === 0) return;
      // The grown-ups' choice on this device wins; otherwise the kid-friendly
      // default. The platform read-aloud voice is not used here on purpose —
      // it is chosen for reading Scripture to an adult, not for a tutor
      // talking to a six-year-old.
      const chosen = readLocal(BUDDY_VOICE_KEY);
      const deviceChoice = chosen?.startsWith(DEVICE_PREFIX) ? chosen.slice(DEVICE_PREFIX.length)
        : chosen && !chosen.startsWith(CLOUD_PREFIX) ? chosen : null;
      const picked = (deviceChoice ? all.find((v) => v.name === deviceChoice) : null) ?? pickKidVoice(all);
      voiceRef.current = picked;
      setVoiceName(picked?.name ?? null);
      setChoices(englishVoices(all));
    };
    apply();
    window.speechSynthesis.addEventListener("voiceschanged", apply);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", apply);
  }, []);

  const choose = useCallback((name: string) => {
    if (name.startsWith(CLOUD_PREFIX)) { writeVoicePref(name); return; }
    const all = window.speechSynthesis.getVoices();
    const v = all.find((x) => x.name === name);
    if (!v) return;
    voiceRef.current = v;
    setVoiceName(v.name);
    writeVoicePref(DEVICE_PREFIX + name);
  }, []);
  // The utterance being spoken is held here so it is not collected mid-sentence,
  // which silences Chrome; and speak() is never called in the same tick as
  // cancel(), which silences Safari on iPad and iPhone.
  const currentRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [speaking, setSpeaking] = useState(false);
  // ── The device voice ────────────────────────────────────────────────────
  // Still here, still the fallback, unchanged: free, instant, and it works on
  // a plane.
  const deviceSpeak = useCallback((text: string, pace = 0.95) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    if (voiceRef.current) u.voice = voiceRef.current;
    u.rate = Math.max(0.5, Math.min(2, rateRef.current * pace));
    u.onstart = () => setSpeaking(true);
    u.onend = () => { if (currentRef.current === u) setSpeaking(false); };
    u.onerror = () => { if (currentRef.current === u) setSpeaking(false); };
    currentRef.current = u;
    primedRef.current = true;
    const wasBusy = synth.speaking || synth.pending;
    if (wasBusy) synth.cancel();
    // Safari leaves synthesis paused after a cancel or a backgrounded tab;
    // a resume is harmless everywhere else.
    try { synth.resume(); } catch { /* not every browser has it */ }
    window.setTimeout(() => { if (currentRef.current === u) synth.speak(u); }, wasBusy ? 150 : 0);
  }, []);

  // ── The cloud voice ─────────────────────────────────────────────────────
  const speak = useCallback((text: string, pace = 0.95) => {
    const said = text.trim();
    if (!said) return;
    const gen = ++genRef.current;

    if (!cloudAvailable || !cloudVoice) { deviceSpeak(said, pace); return; }
    const down = cloudDownRef.current;
    if (down && down.until > Date.now()) { deviceSpeak(said, pace); return; }
    if (down) cloudDownRef.current = null;
    const voice = cloudVoice;

    // Unlock inside the tap. Everything after this point may happen a second
    // later, off the back of a fetch, with no gesture in sight.
    const el = audioRef.current ?? (audioRef.current = new Audio());
    if (!unlockedRef.current) {
      el.src = silentWav();
      el.play().then(() => { unlockedRef.current = true; }).catch(() => { /* the next tap will do */ });
    }
    // And the fallback's door too, while there is still a tap to open it with.
    if (!primedRef.current && typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        window.speechSynthesis.speak(u);
        primedRef.current = true;
      } catch { /* then the device voice was never going to work here either */ }
    }

    const speed = Math.max(0.5, Math.min(1.5, rateRef.current * pace));
    const key = `${voice}|${speed.toFixed(2)}|${said}`;

    const play = (src: string) => {
      if (genRef.current !== gen) return;   // something newer is talking
      el.src = src;
      el.onplay = () => setSpeaking(true);
      el.onended = () => { if (genRef.current === gen) setSpeaking(false); };
      el.onerror = () => { if (genRef.current === gen) { setSpeaking(false); deviceSpeak(said, pace); } };
      el.play().catch(() => { if (genRef.current === gen) deviceSpeak(said, pace); });
    };

    const cached = clipsRef.current.get(key);
    if (cached) { play(cached); return; }

    setLoading(true);
    fetch("/api/children/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ childId, text: said, voice, speed }),
    })
      .then(async (r) => {
        if (r.ok) {
          if (genRef.current === gen) setCloudTrouble(null);
          return r.blob();
        }
        // Remember why, and for how long. Out of credits is not going to fix
        // itself in the next sentence; a 429 might in a minute.
        const code = (await r.json().catch(() => null))?.code as string | undefined;
        const kind = code && code in CLOUD_TROUBLE ? code : r.status === 429 ? "rate" : "provider";
        cloudDownRef.current = { until: Date.now() + (kind === "billing" ? 30 : 3) * 60_000, code: kind };
        setCloudTrouble(CLOUD_TROUBLE[kind]);
        throw new Error(String(r.status));
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        // A sitting is short and the clips are seconds long; a cap keeps a very
        // chatty session from holding on to more than a few megabytes.
        if (clipsRef.current.size > 60) {
          for (const u of clipsRef.current.values()) URL.revokeObjectURL(u);
          clipsRef.current.clear();
        }
        clipsRef.current.set(key, url);
        play(url);
      })
      // No key, no network, a provider outage, a 429 — all the same to a child
      // waiting to be read to. Say it with the device voice instead.
      .catch(() => { if (genRef.current === gen) deviceSpeak(said, pace); })
      .finally(() => setLoading(false));
  }, [childId, cloudAvailable, cloudVoice, deviceSpeak]);

  // Stop: the child (or parent) wants quiet now — mid-story, mid-quiz.
  const stop = useCallback(() => {
    genRef.current++;
    const el = audioRef.current;
    if (el) { el.pause(); el.currentTime = 0; }
    currentRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  // Object URLs outlive the component unless they are let go.
  useEffect(() => {
    const clips = clipsRef.current;
    return () => { for (const u of clips.values()) URL.revokeObjectURL(u); clips.clear(); };
  }, []);

  // The footer names the voice that is actually talking. While the cloud is
  // down that is the device voice, whatever was picked.
  const label = cloudVoice && !cloudTrouble
    ? (voices.find((v) => v.id === cloudVoice)?.label ?? cloudVoice)
    : voiceName;

  return { speak, stop, speaking, loading, voiceName, voiceLabel: label, cloudVoice, cloudTrouble, choices, choose };
}

/**
 * Listen, using the device's own speech recognition (Safari and Chrome both
 * have it; iOS has had it since 14.5). Typing is a lot to ask of a first
 * grader; talking is not. Returns null where the device cannot do it, and the
 * button is simply not drawn.
 */
const noSubscribe = () => () => {};
const hasRecognition = () => !!((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition);

function useListening(
  onResult: (text: string, final: boolean) => void,
  /** A listen ended. `heard` is false for silence; `blocked` when the browser refused the microphone. */
  onEnd?: (heard: boolean, blocked: boolean) => void,
) {
  const recRef = useRef<any>(null);
  const [listening, setListening] = useState(false);
  const heardRef = useRef(false);
  const blockedRef = useRef(false);
  const endCb = useRef(onEnd);
  useEffect(() => { endCb.current = onEnd; });
  // Read once on the client, false on the server, no state to set in an effect.
  const supported = useSyncExternalStore(noSubscribe, hasRecognition, () => false);
  const cb = useRef(onResult);
  useEffect(() => { cb.current = onResult; });
  useEffect(() => {
    if (!supported) return;
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: any) => {
      let text = "";
      let final = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      if (text.trim()) heardRef.current = true;
      cb.current(text.trim(), final);
    };
    rec.onend = () => { setListening(false); endCb.current?.(heardRef.current, blockedRef.current); };
    rec.onerror = (e: any) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") blockedRef.current = true;
      setListening(false);
    };
    recRef.current = rec;
    return () => { try { rec.abort(); } catch { /* already stopped */ } };
  }, [supported]);
  const start = useCallback(() => {
    if (!recRef.current) return;
    heardRef.current = false; blockedRef.current = false;
    try { window.speechSynthesis?.cancel(); recRef.current.start(); setListening(true); } catch { setListening(false); endCb.current?.(false, true); }
  }, []);
  const stop = useCallback(() => { try { recRef.current?.stop(); } catch { /* fine */ } }, []);
  return { supported, listening, start, stop };
}

export default function KidClient({ childId, name, gradeLabel, tasks: initialTasks, exercises, spelling, stars: initialStars, openTo = "home", cloudVoices = [], kidMode = false, streak: initialStreak = 0, path = null }: Props) {
  const { speak, stop, speaking, loading, voiceLabel, cloudVoice, cloudTrouble, choices, choose } = useSpeech(childId, cloudVoices);
  const hasCloud = cloudVoices.length > 0;
  const [pickingVoice, setPickingVoice] = useState(false);
  const first = name.split(" ")[0] || name;
  const [tasks, setTasks] = useState<ChildTask[]>(initialTasks);
  const [stars, setStars] = useState(initialStars);
  const [streak, setStreak] = useState(initialStreak);
  const [view, setView] = useState<View>(openTo === "buddy" ? { kind: "tutor" } : { kind: "home" });
  const [burst, setBurst] = useState<string | null>(null);
  const [pathDone, setPathDone] = useState<PathSubject[]>(() => (path ?? []).filter((p) => p.doneToday).map((p) => p.subject));
  const open = tasks.filter((t) => !t.completedAt);
  const doneToday = tasks.filter((t) => t.completedAt);

  const allWords = spelling ? [...spelling.words, ...spelling.sightWords] : [];
  const activities = activitiesFor(allWords.length > 0);

  function celebrate(text: string) {
    setBurst(text);
    speak(text, 1);
    setTimeout(() => setBurst(null), 2200);
  }

  function askBuddy() {
    setView({ kind: "tutor" });
    speak(`Hi ${first}! I'm Buddy. What do you want to do?`);
  }
  // The few words spoken here are inside the tap, which is what lets Buddy's
  // answer be heard on an iPad when it arrives a second later.
  function startActivity(a: Activity) {
    setView({ kind: "tutor", starter: a.prompt, mode: a.mode });
    speak(a.lead, 1);
  }

  async function finish(task: ChildTask, earned: number) {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completedAt: new Date().toISOString(), stars: earned } : t)));
    setStars((s) => ({ total: s.total + earned, week: s.week + earned }));
    if (doneToday.length === 0) setStreak((n) => n + 1);   // today's first finished job
    const before = levelFor(stars.total), after = levelFor(stars.total + earned);
    celebrate(after.number > before.number
      ? `Level up! You are a ${after.name} now!`
      : `${PRAISE[Math.floor(Math.random() * PRAISE.length)]} ${earned} star${earned === 1 ? "" : "s"}!`);
    setView({ kind: "home" });
    await completeTask(childId, task.id, earned);
  }

  const voicePicker = pickingVoice ? (
          <div style={{ background: "var(--panel)", borderRadius: 24, marginTop: 18, padding: "16px 20px", fontSize: 17 }}>
            <div style={{ fontSize: 14, color: "var(--ios-label-2)", marginBottom: 8 }}>For grown-ups: pick the voice Buddy uses on this device. Tap a name to hear it.</div>

            {/* Buddy's own voices first. They are better than anything on the
                device by a wide margin, and they sound the same on every screen
                the family opens this on. */}
            {hasCloud && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700,  color: "var(--ios-label-3)", margin: "10px 0 4px" }}>MAI voices</div>
                {cloudTrouble && (
                  <div role="status" style={{ fontSize: 14, lineHeight: "19px", color: "var(--ios-orange, #ff9500)", background: "var(--ios-fill)", borderRadius: 10, padding: "8px 10px", margin: "4px 0 8px" }}>
                    {cloudTrouble}
                  </div>
                )}
                {cloudVoices.map((v) => {
                  const on = cloudVoice === v.id;
                  return (
                    <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--ios-separator)" }}>
                      <button
                        type="button"
                        onClick={() => { choose(`openai:${v.id}`); speak(`Hi ${first}, I'm Buddy! Let's learn something.`, 1); }}
                        style={{ flex: 1, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0 }}
                      >
                        <span style={{ display: "block", fontSize: 17, fontWeight: on ? 800 : 500, color: on ? "var(--ios-tint)" : "var(--ios-label)" }}>
                          {v.label}{on ? " (on)" : ""}
                        </span>
                        <span style={{ display: "block", fontSize: 13, color: "var(--ios-label-2)", marginTop: 1 }}>{v.note}</span>
                      </button>
                    </div>
                  );
                })}
                <div style={{ fontSize: 12, fontWeight: 700,  color: "var(--ios-label-3)", margin: "14px 0 4px" }}>On this device</div>
              </div>
            )}

            {choices.length === 0 && <div style={{ fontSize: 15, color: "var(--ios-label-3)" }}>No voices loaded yet — tap the sound check first.</div>}
            {(["en-US", "other"] as const).map((group) => {
              const list = choices.filter((v) => ((v.lang || "").replace("_", "-") === "en-US") === (group === "en-US"));
              if (list.length === 0) return null;
              return (
                <div key={group}>
                  <div style={{ fontSize: 12, fontWeight: 700,  color: "var(--ios-label-3)", margin: "10px 0 4px" }}>{group === "en-US" ? "US English" : "Other English"}</div>
                  {list.map((v) => {
                    const q = /\bpremium\b/i.test(v.name) ? "Premium" : /\benhanced\b/i.test(v.name) ? "Enhanced" : CLASSIC.test(v.name) ? "Classic" : null;
                    return (
                      <div key={v.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--ios-separator)" }}>
                        <button type="button" onClick={() => { choose(v.name); speak(`Hi ${first}, I'm Buddy! Let's learn something.`, 1); }} style={{ flex: 1, textAlign: "left", background: "none", border: "none", fontSize: 17, fontWeight: !cloudVoice && v.name === voiceLabel ? 800 : 500, color: !cloudVoice && v.name === voiceLabel ? "var(--ios-tint)" : "var(--ios-label)", cursor: "pointer", padding: 0 }}>
                          {v.name.replace(/\s*\((premium|enhanced)\)/i, "")}{!cloudVoice && v.name === voiceLabel ? " (on)" : ""}
                        </button>
                        {q && <span style={{ fontSize: 11, fontWeight: 700, color: q === "Premium" ? "var(--ios-green)" : q === "Enhanced" ? "var(--ios-tint)" : "var(--ios-label-3)", border: "1px solid currentColor", borderRadius: 999, padding: "2px 8px" }}>{q}</span>}
                        <span style={{ fontSize: 12, color: "var(--ios-label-3)" }}>{v.lang}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <div style={{ fontSize: 13, color: "var(--ios-label-2)", lineHeight: 1.5, marginTop: 12, padding: "10px 12px", background: "var(--ios-fill)", borderRadius: 10 }}>
              {hasCloud
                ? <><strong>MAI voices need the internet.</strong> They sound far better and they sound the same on every device, but out of signal Buddy falls back to the device voice below without saying anything about it — so it is worth having a good one of those too.</>
                : <><strong>The natural ones have to be downloaded first.</strong></>}
              {" "}On the iPad or iPhone: Settings → Accessibility → Spoken Content → Voices → English → tap <em>Ava</em>, <em>Zoe</em>, <em>Evan</em> or <em>Nathan</em> and download the <em>Premium</em> version (about 200 MB each). Then close Safari fully and reopen this screen; they appear here marked Premium. The <em>Classic</em> voices — Fred, Junior, Kathy, Ralph — are a Mac thing; an iPad or iPhone does not ship them, so they only show up here on a computer.
            </div>
          </div>
  ) : null;

  // ── Home: Buddy, today's path, things to explore ────────────────────────
  if (view.kind === "home") {
    const greeting = open.length === 0
      ? (doneToday.length > 0 ? `You finished everything, ${first}! Want to explore?` : `Hi ${first}! No jobs right now. Let's explore!`)
      : doneToday.length === 0
        ? `Hi ${first}! You have ${open.length} job${open.length === 1 ? "" : "s"} today. Ready?`
        : `Great going, ${first}! ${open.length} more to go.`;
    // What is left first, then what is finished, so the next thing is always at the top.
    const openJob = (t: ChildTask) => {
      // Assigned pages open straight into the pencil pages; anything else opens its card.
      if (t.payload.pages) { setView({ kind: "workbook", taskId: t.id }); return; }
      setView({ kind: "task", task: t }); speak(t.title);
    };
    const pagesDone = doneToday.some((t) => t.title === "Buddy workbook");
    const nextJob = open[0] ?? null;
    return (
      <Shell burst={burst} speaking={speaking} loading={loading} onStop={stop}>
        <header className="b-top"><LevelBar stars={stars.total} streak={streak} /></header>

        <section className="b-hero">
          <Mascot mood={burst ? "cheer" : speaking ? "talking" : "idle"} />
          <button type="button" className="b-say" onClick={() => speak(greeting, 1)} aria-label={`${greeting} Tap to hear it.`}>{greeting}</button>
          <div className="b-next">
            {/* The one obvious thing to do: the next job, or today's pages when there is none. */}
            <button type="button" className="b-btn b-btn--go b-btn--big kid-press" onClick={() => (nextJob ? openJob(nextJob) : setView({ kind: "workbook" }))}>
              {nextJob ? "Let\u2019s go" : pagesDone ? "Do more pages" : "Start today\u2019s pages"}
            </button>
            {(open.length > 0 || doneToday.length > 0) && (
              <ul className="b-jobs" aria-label="Today's jobs">
                {open.map((t) => <JobRow key={t.id} icon={TASK_ICON[t.kind] ?? "star"} label={t.title} state={t === nextJob ? "now" : "later"} onTap={() => openJob(t)} />)}
                {doneToday.map((t) => <JobRow key={t.id} icon="check" label={t.title} state="done" stars={t.stars} />)}
              </ul>
            )}
          </div>
        </section>

        {path && (
          // His own path, apart from what school sent home.
          <section aria-labelledby="b-levelup">
            <h2 className="b-h2" id="b-levelup">Level up</h2>
            <div className="b-pair">
              {path.map((p) => {
                const done = pathDone.includes(p.subject), math = p.subject === "math";
                return (
                  <button key={p.subject} type="button" className="b-path kid-press" style={{ "--c": math ? "var(--peach)" : "var(--mint)" } as React.CSSProperties} onClick={() => setView({ kind: "path", subject: p.subject })}>
                    <Icon name={math ? "numbers" : "book"} size={40} />
                    <span><strong>{p.label}</strong>{!p.started ? "Find my starting place" : done ? "Done today" : "Today\u2019s practice"}</span>
                    {p.started && <span className="b-bar" role="img" aria-label={`${p.solid} of ${p.total} skills finished`}><i style={{ width: `${Math.max(3, (p.solid / p.total) * 100)}%` }} /></span>}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section aria-labelledby="b-explore">
          <h2 className="b-h2" id="b-explore">Play with Buddy</h2>
          <div className="b-tiles">
            <Tile icon="chat" label="Talk to Buddy" tone="moon" onTap={askBuddy} />
            {nextJob && <Tile icon="pencil" label={pagesDone ? "More pages" : "Today\u2019s pages"} tone="sky" onTap={() => setView({ kind: "workbook" })} />}
            {!path && <Tile icon="numbers" label="Math pages" tone="peach" onTap={() => setView({ kind: "workbook", mode: "math" })} />}
            {allWords.length > 0 && <Tile icon="letters" label="My words" tone="peach" onTap={() => { setView({ kind: "practice" }); speak("Let's practice your words!", 1); }} />}
            {activities.map((a) => <Tile key={a.label} icon={a.icon} label={a.label} tone={a.tone} onTap={() => startActivity(a)} />)}
          </div>
        </section>

        {voicePicker}
        <Footer
          childId={childId}
          kidMode={kidMode}
          onTest={() => speak(`Hi ${first}! Can you hear me? Let's go!`, 1)}
          onVoice={() => setPickingVoice((v) => !v)}
          voiceLabel={pickingVoice ? "Done" : `Voice${voiceLabel ? `: ${voiceLabel.replace(/\s*\(.*?\)/g, "")}` : ""}`}
        />
      </Shell>
    );
  }

  // ── Practising this week's words, any time, no job needed ───────────────
  // ── The workbook: today's pages, written with the pencil ────────────────
  if (view.kind === "workbook") {
    return (
      <Shell work burst={burst} speaking={speaking} loading={loading} onStop={stop}>
        <Workbook key={view.taskId ?? view.mode ?? "mixed"} mode={view.mode ?? "mixed"} taskId={view.taskId} childId={childId} first={first} speak={speak} onBack={() => { stop(); setView({ kind: "home" }); }}
          onFinish={(earned, right, total) => {
            setStars((st) => ({ total: st.total + earned, week: st.week + earned }));
            if (doneToday.length === 0) setStreak((n) => n + 1);
            const assigned = view.taskId;
            setTasks((ts) => assigned
              ? ts.map((t) => (t.id === assigned ? { ...t, completedAt: new Date().toISOString(), stars: earned } : t))
              : [...ts, { id: `wb-${Date.now()}`, kind: "custom", exerciseId: null, title: "Buddy workbook", instructions: null, payload: {}, assignedOn: new Date().toISOString().slice(0, 10), dueOn: null, completedAt: new Date().toISOString(), stars: earned, childNote: null }]);
            celebrate(`${right} of ${total} right the first time! ${earned} star${earned === 1 ? "" : "s"}!`);
            setView({ kind: "home" });
          }} />
      </Shell>
    );
  }

  // ── His own path: one short set, then back home ─────────────────────────
  if (view.kind === "path") {
    return (
      <Shell burst={burst} speaking={speaking} loading={loading} onStop={stop} work>
        <MyPath childId={childId} first={first} subject={view.subject} speak={speak} onBack={() => { stop(); setView({ kind: "home" }); }}
          onFinish={(earned, words) => {
            setStars((st) => ({ total: st.total + earned, week: st.week + earned }));
            if (doneToday.length === 0) setStreak((n) => n + 1);
            const title = `Daily practice: ${view.subject === "math" ? "Math" : "Reading"}`;
            setTasks((ts) => [...ts, { id: `path-${ts.length}-${view.subject}`, kind: "custom", exerciseId: null, title, instructions: null, payload: {}, assignedOn: "", dueOn: null, completedAt: new Date().toISOString(), stars: earned, childNote: null }]);
            setPathDone((d) => (d.includes(view.subject) ? d : [...d, view.subject]));
            celebrate(`${words} ${earned} star${earned === 1 ? "" : "s"}!`);
            setView({ kind: "home" });
          }} />
      </Shell>
    );
  }

  if (view.kind === "practice") {
    return (
      <Shell burst={burst} speaking={speaking} loading={loading} onStop={stop} work>
        <SpellingRun words={allWords} speak={speak} childId={childId} weekId={spelling?.weekId ?? null} onBack={() => setView({ kind: "home" })}
          onFinish={(right) => { celebrate(right > 0 ? `You spelled ${right} word${right === 1 ? "" : "s"}! Great practice!` : "Good try! Practice makes you stronger!"); setView({ kind: "home" }); }}
          onRight={(w) => celebrate(`${PRAISE[Math.floor(Math.random() * PRAISE.length)]} ${w}!`)} />
      </Shell>
    );
  }

  // ── A task ──────────────────────────────────────────────────────────────
  if (view.kind === "task") {
    const t = view.task;
    if (t.kind === "spelling" && (t.payload.words?.length ?? 0) > 0) {
      return (
        <Shell burst={burst} speaking={speaking} loading={loading} onStop={stop} work>
          <SpellingRun words={t.payload.words!} speak={speak} childId={childId} weekId={spelling?.weekId ?? null} onBack={() => setView({ kind: "home" })} onFinish={(right) => finish(t, right >= t.payload.words!.length ? 3 : right > 0 ? 2 : 1)} onRight={(w) => celebrate(`${PRAISE[Math.floor(Math.random() * PRAISE.length)]} ${w}!`)} />
        </Shell>
      );
    }
    const ex = t.exerciseId ? exercises.find((e) => e.id === t.exerciseId) : null;
    const text = t.instructions ?? t.payload.steps ?? ex?.steps ?? "";
    return (
      <Shell burst={burst} speaking={speaking} loading={loading} onStop={stop} work>
        <BackButton onClick={() => { stop(); setView({ kind: "home" }); }} />
        <div style={{ display: "flex", alignItems: "center", gap: 18, margin: "20px 0" }}>
          <Mascot mood={speaking ? "talking" : "idle"} size={104} />
          <h1 style={{ fontSize: "clamp(28px, 5vw, 40px)", fontWeight: 600, lineHeight: 1.15, minWidth: 0 }}>{t.title}</h1>
        </div>
        {text && <div className="b-paper" style={{ fontSize: 23, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{text}</div>}
        <div style={{ display: "grid", gap: 12, marginTop: 20 }}>
          <button type="button" className="b-btn b-btn--go kid-press" onClick={() => finish(t, 1)}><Icon name="star" />I did it!</button>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            {text && <button type="button" className="b-btn b-grow kid-press" onClick={() => speak(`${t.title}. ${text}`)}><Icon name="sound" />Read it to me</button>}
            {/* Stuck is the moment help is wanted. Going Back, finding the owl and
                starting over is three taps and a lost train of thought. */}
            <button type="button" className="b-btn b-grow kid-press"
              onClick={() => { setView({ kind: "tutor", mode: "job", starter: `I need help with this job: ${t.title}.${text ? ` It says: ${text.slice(0, 300)}` : ""}` }); speak("Okay, let's figure it out together!", 1); }}>
              <Icon name="chat" />Help me, Buddy
            </button>
          </div>
        </div>
        <Footer childId={childId} kidMode={kidMode} />
      </Shell>
    );
  }

  // ── Tutor ───────────────────────────────────────────────────────────────
  return (
    <Shell burst={burst} speaking={speaking} loading={loading} onStop={stop}>
      <BackButton onClick={() => setView({ kind: "home" })} />
      <Tutor key={view.starter ?? "open"} childId={childId} first={first} gradeLabel={gradeLabel} speak={speak} speaking={speaking} stopSpeaking={stop} activities={activities} starter={view.starter} startMode={view.mode ?? "open"} />
      <Footer childId={childId} kidMode={kidMode} />
    </Shell>
  );
}

function Shell({ children, burst, speaking, loading, onStop, work = false }: { children: React.ReactNode; burst: string | null; speaking?: boolean; loading?: boolean; onStop?: () => void; work?: boolean }) {
  return (
    <Night work={work}>
      {children}
      {loading && !speaking && <div role="status" className="b-btn b-hush"><Icon name="sound" />One moment…</div>}
      {speaking && onStop && <button type="button" className="b-btn b-hush kid-press" onClick={onStop} aria-label="Stop talking"><Icon name="stop" />Stop</button>}
      {burst && (
        <>
          <div aria-live="polite" className="b-cheer"><div><Mascot mood="cheer" size={150} />{burst}</div></div>
          <Confetti />
        </>
      )}
    </Night>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="b-btn b-btn--tool kid-press" onClick={onClick}><Icon name="back" size={22} />Back</button>;
}

function Footer({ childId, onVoice, onTest, voiceLabel, kidMode = false }: { childId: string; onVoice?: () => void; onTest?: () => void; voiceLabel?: string; kidMode?: boolean }) {
  return (
    <div className="b-foot">
      {onTest && <button type="button" onClick={onTest}><Icon name="sound" size={20} />Can&rsquo;t hear Buddy?</button>}
      {onVoice && <button type="button" onClick={onVoice}>{voiceLabel}</button>}
      {!kidMode && <Link href={`/children/${childId}`}>Grown-ups</Link>}
    </div>
  );
}

// ── Spelling: listen, spell, check ──────────────────────────────────────────

function SpellingRun({ words, speak, childId, weekId, onBack, onFinish, onRight }: {
  words: string[]; speak: (t: string, rate?: number) => void; childId: string; weekId: string | null;
  onBack: () => void; onFinish: (right: number) => void; onRight: (w: string) => void;
}) {
  const [i, setI] = useState(0);
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(false);
  const [right, setRight] = useState(0);
  const [wrongOnce, setWrongOnce] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const word = words[i];

  useEffect(() => { speak(`Spell: ${word}`); inputRef.current?.focus(); }, [i, word, speak]);
  function go(next: number) { setTyped(""); setShown(false); setWrongOnce(false); setI(next); }

  function check() {
    const ok = typed.trim().toLowerCase() === word.toLowerCase();
    if (ok) {
      setRight((r) => r + 1);
      onRight(word);
      if (weekId) markWordPracticed(childId, weekId, word, 1);
      setTimeout(() => (i + 1 < words.length ? go(i + 1) : onFinish(right + 1)), 900);
    } else {
      setWrongOnce(true);
      setTyped("");
      speak(`Not yet. Listen again: ${word}. Try again.`, 0.9);
    }
  }

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <BackButton onClick={onBack} />
        <StepDots total={words.length} at={i} />
      </div>
      <div className="b-split" style={{ marginTop: 20 }}>
        <div className="b-paper" style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 26, fontWeight: 600, marginBottom: 14 }}>Listen, then spell it</h1>
          <div style={{ display: "flex", justifyContent: "center" }}><SoundButton onTap={() => speak(word)} label="Hear the word" /></div>
          {/* The word is not on the screen at all until a first try or "Show me": a child can read a faint word. */}
          <div aria-label={shown ? word : `${word.length} letters`} style={{ marginTop: 18, minHeight: 60, display: "flex", justifyContent: "center", alignItems: "center", gap: 10, fontSize: 46, fontWeight: 600, letterSpacing: shown ? "0.1em" : 0 }}>
            {shown ? word : Array.from(word, (_, k) => <i key={k} style={{ width: 14, height: 14, borderRadius: "50%", background: "#D9CFBB" }} />)}
          </div>
        </div>
        <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
          <input
            ref={inputRef}
            className="b-field"
            aria-label="Spell the word"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") check(); }}
            autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} inputMode="text"
            style={{ minHeight: 80, fontSize: 36, fontWeight: 600, letterSpacing: "0.1em", textAlign: "center" }}
            placeholder="type here"
          />
          <button type="button" className="b-btn b-btn--go kid-press" onClick={check} disabled={!typed.trim()}>Check it</button>
          <div style={{ display: "flex", gap: 12 }}>
            {/* A peek is a hint, and a hint comes after a try. */}
            {wrongOnce && <button type="button" className="b-btn b-grow kid-press" onClick={() => { setShown(true); speak(word.split("").join(", "), 0.8); }}><Icon name="eye" />Show me</button>}
            <button type="button" className="b-btn b-grow kid-press" onClick={() => (i + 1 < words.length ? go(i + 1) : onFinish(right))}>Skip</button>
          </div>
          <div aria-live="polite" style={{ textAlign: "center", minHeight: 28, color: "var(--mist)" }}>{wrongOnce && !shown ? "Not yet. Listen and try again." : right > 0 && <Stars n={right} size={26} />}</div>
        </div>
      </div>
    </>
  );
}

// ── Buddy, the tutor ────────────────────────────────────────────────────────

/** Words Buddy is testing arrive as [[word]]: hidden on screen, spoken aloud, shown after the child's first try. */
const HIDDEN = /\[\[([^\]]+)\]\]/g;
function forSpeech(text: string): string { return text.replace(HIDDEN, "$1"); }
function forScreen(text: string, revealed: boolean): string { return text.replace(HIDDEN, (_m, w: string) => (revealed ? w : "•".repeat(Math.min(8, Math.max(3, w.length))))); }

/**
 * Keep-talking limits. A conversation is meant to feel like one, not to run
 * all evening on its own: Buddy listens again after each answer, but stops
 * after two silences in a row, after a run of turns, and after a stretch of
 * time — and then it is one tap to carry on.
 */
const KEEP_TALKING_TURNS = 20;
const KEEP_TALKING_MINUTES = 15;
const KEEP_TALKING_SILENCES = 2;

function Tutor({ childId, first, gradeLabel, speak, speaking, stopSpeaking, activities, starter, startMode = "open" }: { childId: string; first: string; gradeLabel: string | null; speak: (t: string, rate?: number) => void; speaking: boolean; stopSpeaking: () => void; activities: Activity[]; starter?: string; startMode?: BuddyMode }) {
  // The activity in play. A tile sets it; it stays until another tile is
  // tapped, so "fifteen" in a math game and "fifteen" in a verse are judged
  // by different rules. A ref as well, because send() runs from callbacks.
  const [mode, setModeState] = useState<BuddyMode>(startMode);
  const modeRef = useRef<BuddyMode>(startMode);
  const setMode = (m: BuddyMode) => { modeRef.current = m; setModeState(m); };
  // randomUUID needs a secure context; getRandomValues does not, so the
  // fallback is just as unguessable rather than a Math.random string.
  const [sessionId] = useState(() => (typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")));
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string; revealed?: boolean }[]>([
    { role: "assistant", content: `Hi ${first}! I'm Buddy. What do you want to do?` },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [heard, setHeard] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  // Follow the talk down, but open at the top: the owl and what he can do come first.
  useEffect(() => { if (messages.length > 1) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages]);
  // ── Keep talking ──────────────────────────────────────────────────────────
  // On by default once the child has used the microphone: after Buddy has
  // finished speaking, the microphone opens again by itself, so a back-and-
  // forth needs no tapping. Never while Buddy is talking — he would hear
  // himself — and never past the limits above.
  const [keepTalking, setKeepTalking] = useState(true);
  const keepTalkingRef = useRef(true);
  useEffect(() => { keepTalkingRef.current = keepTalking; }, [keepTalking]);
  const [handsFree, setHandsFreeState] = useState(false);  // the child started with the mic
  const handsFreeRef = useRef(false);
  const setHandsFree = useCallback((v: boolean) => { handsFreeRef.current = v; setHandsFreeState(v); }, []);
  const [pausedWhy, setPausedWhy] = useState<string | null>(null);
  const run = useRef({ turns: 0, startedAt: 0, silences: 0 });
  const awaitingVoice = useRef(false);                    // a reply came back and has not finished speaking

  const pause = useCallback((why: string) => {
    setHandsFree(false);
    awaitingVoice.current = false;
    setPausedWhy(why);
  }, [setHandsFree]);

  // ── Waiting out a pause ───────────────────────────────────────────────────
  // The recogniser calls a sentence finished at the first breath. A child
  // reciting a verse, or thinking mid-answer, breathes a lot — and each
  // breath used to send half an answer. So a finished phrase is held for a
  // moment: if more comes, it is added; if not, the whole thing is sent. A
  // one- or two-word answer ("fifteen") is held only briefly.
  const pending = useRef("");
  const grace = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  // Defined below, once the recogniser and send() exist; reached through a ref
  // because the recogniser's own callbacks need it.
  const flushRef = useRef<() => void>(() => undefined);
  const sendRef = useRef<(text: string, byVoice?: boolean) => Promise<void>>(async () => undefined);
  const listenRef = useRef<() => void>(() => undefined);
  const flush = () => flushRef.current();

  const ears = useListening(
    (text, final) => {
      if (text && grace.current) { clearTimeout(grace.current); grace.current = null; }
      setHeard(`${pending.current} ${text}`.trim());
      if (final && text) {
        run.current.silences = 0;
        pending.current = `${pending.current} ${text}`.trim();
        const words = pending.current.split(/\s+/).length;
        grace.current = setTimeout(flush, words <= 2 ? 700 : 1600);
      }
    },
    (heardSomething, blocked) => {
      // Mid-pause: the recogniser stopped at the breath; open it again so the
      // rest of the sentence is caught while the phrase is being held.
      if (pending.current && !busyRef.current) { setTimeout(() => { if (pending.current && !busyRef.current) listenRef.current(); }, 120); return; }
      if (busyRef.current || awaitingVoice.current) return;   // Buddy's turn, not a silence
      if (!handsFreeRef.current) return;
      if (blocked) { pause("Tap the button to talk. This device needs a tap each time."); return; }
      if (heardSomething) return;
      run.current.silences += 1;
      if (run.current.silences >= KEEP_TALKING_SILENCES) {
        pause(`Buddy stopped listening because it got quiet. Tap to keep talking, ${first}!`);
      } else {
        // One quiet turn: try once more.
        setTimeout(() => { if (handsFreeRef.current) listenRef.current(); }, 600);
      }
    },
  );

  useEffect(() => {
    listenRef.current = ears.start;
    flushRef.current = () => {
      if (grace.current) { clearTimeout(grace.current); grace.current = null; }
      const text = heardAsNumbers(pending.current.trim(), modeRef.current === "math");
      pending.current = "";
      setHeard("");
      if (!text) return;
      busyRef.current = true;                 // before the recogniser's onend arrives
      ears.stop();
      void sendRef.current(text, true);
    };
  });

  function startTalking() {
    stopSpeaking();
    setPausedWhy(null);
    if (keepTalking) {
      setHandsFree(true);
      if (!run.current.startedAt || pausedWhy) run.current = { turns: 0, startedAt: Date.now(), silences: 0 };
    }
    ears.start();
  }
  function stopTalking() {
    setHandsFree(false);
    awaitingVoice.current = false;
    // Whatever was said before the tap is the answer; nothing is thrown away.
    if (pending.current) { flush(); return; }
    ears.stop();
  }

  // Buddy finished speaking: listen again, within reason.
  const wasSpeaking = useRef(false);
  useEffect(() => {
    const ended = wasSpeaking.current && !speaking;
    wasSpeaking.current = speaking;
    if (!ended || !handsFree || !awaitingVoice.current || busy || ears.listening) return;
    awaitingVoice.current = false;
    const r = run.current;
    if (r.turns >= KEEP_TALKING_TURNS) { pause(`That was a lot of great talking! Take a break, or tap to keep going.`); return; }
    if (Date.now() - r.startedAt > KEEP_TALKING_MINUTES * 60_000) { pause(`Time for a little break. Tap when you want to talk again.`); return; }
    const t = setTimeout(() => { if (handsFreeRef.current) ears.start(); }, 450);
    return () => clearTimeout(t);
  }, [speaking, handsFree, busy, ears, pause]);
  // (handsFree in the deps re-runs the check when hands-free is switched on.)

  // If the voice never starts (no sound on this device), do not wait forever.
  useEffect(() => {
    if (!handsFree || busy) return;
    const t = setTimeout(() => {
      if (handsFreeRef.current && awaitingVoice.current && !speaking && !ears.listening) { awaitingVoice.current = false; ears.start(); }
    }, 9000);
    return () => clearTimeout(t);
  }, [messages, handsFree, busy, speaking, ears]);

  async function send(text: string, byVoice = false) {
    const q = text.trim();
    if (!q || busy) return;
    // Typing or a quick button ends hands-free; the next mic tap starts it again.
    if (!byVoice) setHandsFree(false);
    else run.current.turns += 1;
    busyRef.current = true;
    setInput("");
    const next = [...messages, { role: "user" as const, content: q }];
    setMessages(next);
    setBusy(true);
    try {
      const res = await fetch("/api/children/tutor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ childId, sessionId, mode: modeRef.current, messages: next.slice(-20).map((m) => ({ role: m.role, content: m.content })) }) });
      const data = await res.json();
      const reply = res.ok ? String(data.reply) : "Hmm, I got a little mixed up. Ask me again?";
      setMessages((m) => [...m, { role: "assistant", content: reply, revealed: false }]);
      if (byVoice) awaitingVoice.current = true;
      speak(forSpeech(reply));
    } catch {
      setMessages((m) => [...m, { role: "assistant", content: "Hmm, I got a little mixed up. Ask me again?" }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // An activity tile or "Help me, Buddy" arrives with its first line already
  // chosen. It is sent once, a beat after the screen appears, as if the child
  // had said it.
  const started = useRef(false);
  useEffect(() => { sendRef.current = send; });
  useEffect(() => {
    if (!starter || started.current) return;
    const t = setTimeout(() => {
      started.current = true;
      // An activity is a conversation from its first line: once Buddy has
      // said his opening, the microphone opens for the child's turn, the same
      // as everywhere else. It used to wait for a tap here and nowhere else.
      const talk = keepTalkingRef.current && hasRecognition();
      if (talk) { setHandsFree(true); run.current = { turns: 0, startedAt: Date.now(), silences: 0 }; }
      void sendRef.current(starter, talk);
    }, 350);
    return () => clearTimeout(t);
  }, [starter]);

  const mood: Mood = ears.listening ? "listening" : busy ? "thinking" : speaking ? "talking" : "idle";
  const status = ears.listening ? (heard ? `“${heard}”` : "I'm listening…")
    : busy ? "Hmm, let me think…"
    : speaking ? "Buddy is talking"
    : handsFree ? "Your turn!"
    : ears.supported ? "Tap the button and talk to me" : "Type a question for me";
  const fresh = messages.length === 1 && !starter;

  return (
    <div className="b-talk">
      <div className="b-talk-owl">
        <Mascot mood={mood} />
        <div aria-live="polite" style={{ fontSize: 22, fontWeight: 500, minHeight: 30, color: ears.listening ? "var(--teal)" : "var(--mist)" }}>{status}</div>
        {ears.supported && (
          <>
            <button type="button" onClick={ears.listening || handsFree ? stopTalking : startTalking} disabled={busy && !handsFree}
              className={`b-btn b-btn--go b-mic kid-press${ears.listening ? " b-mic--on" : handsFree ? " b-mic--wait" : ""}`}>
              <Icon name={ears.listening ? "stop" : handsFree ? "pause" : "mic"} size={32} />{ears.listening ? "I\u2019m done" : handsFree ? "Stop" : "Tap and talk"}
            </button>
            {pausedWhy && !handsFree && <div style={{ fontSize: 18, color: "var(--mist)" }}>{pausedWhy}</div>}
          </>
        )}
      </div>

      <div style={{ display: "grid", gap: 18, minWidth: 0 }}>
        <div className="b-lines">
          {messages.map((m, i) => m.role === "user" ? (
            <div key={i} className="b-line b-line--me">{m.content}</div>
          ) : (
            // What Buddy just said is the big thing on the page; what he said before steps back.
            <div key={i} className={i === messages.length - 1 ? "b-line b-line--now" : "b-line"}>
              {forScreen(m.content, m.revealed !== false)}
              {i > 0 && (
                <div className="b-mini">
                  <button type="button" className="b-btn b-btn--tool kid-press" onClick={() => speak(forSpeech(m.content))}><Icon name="sound" size={22} />Again</button>
                  {m.content.search(HIDDEN) >= 0 && m.revealed === false && (
                    <button type="button" className="b-btn b-btn--tool kid-press" onClick={() => setMessages((all) => all.map((x, k) => (k === i ? { ...x, revealed: true } : x)))}><Icon name="eye" size={22} />Show me</button>
                  )}
                </div>
              )}
            </div>
          ))}
          {busy && <div className="b-line" aria-hidden style={{ display: "flex", gap: 8, width: "fit-content" }}>{[0, 1, 2].map((d) => <i key={d} style={{ width: 12, height: 12, borderRadius: "50%", background: "#fff", animation: `b-dot 1s ease-in-out ${d * 0.18}s infinite` }} />)}</div>}
          <div ref={endRef} />
        </div>

        {/* Before anything has been said: what Buddy can do, as pictures. After
            that the same choices shrink to a row, so the talk has the room. */}
        {fresh ? (
          <div className="b-tiles b-tiles--two">
            {activities.map((a) => <Tile key={a.label} icon={a.icon} label={a.label} tone={a.tone} onTap={() => { setMode(a.mode); speak(a.lead, 1); void send(a.prompt); }} />)}
          </div>
        ) : (
          <div className="b-chips">
            {activities.map((a) => <button key={a.label} type="button" className="b-btn b-btn--tool kid-press" aria-pressed={mode === a.mode} disabled={busy} onClick={() => { setMode(a.mode); void send(a.prompt); }}><Icon name={a.icon} size={22} />{a.label}</button>)}
          </div>
        )}

        <div style={{ display: "flex", gap: 10 }}>
          <input id="buddy-type" className="b-field" aria-label="Type to Buddy" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(input); }} placeholder={ears.supported ? "Or type here" : "Ask Buddy"} />
          <button type="button" className="b-btn kid-press" onClick={() => send(input)} disabled={busy || !input.trim()}>Send</button>
        </div>
        <div style={{ display: "grid", gap: 6, justifyItems: "start", fontSize: 16, color: "var(--mist)" }}>
          {ears.supported && (
            <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44 }}>
              <input type="checkbox" checked={keepTalking} onChange={(e) => { setKeepTalking(e.target.checked); if (!e.target.checked) setHandsFree(false); }} style={{ width: 22, height: 22, accentColor: "#FFD24A" }} />
              For grown-ups: keep listening after each answer
            </label>
          )}
          <span>Buddy is a {gradeLabel ?? "school"} tutor and only talks about learning.</span>
        </div>
      </div>
    </div>
  );
}
