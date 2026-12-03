import { createDemoRenderer } from "./animations.js?v=1";

// Exact circuit from the workout list (ES = Each Side -> Left then Right)
const CIRCUIT = [
  {
    id: "reverse-plank",
    type: "reverse-plank",
    name: "reverse plank",
    side: null,
    cue: "hands under shoulders, squeeze glutes, lift hips into a straight line",
  },
  {
    id: "hip-dips",
    type: "hip-dips",
    name: "hip dips",
    side: null,
    cue: "forearm plank, slowly twist and dip one hip toward the mat, then switch",
  },
  {
    id: "shoulder-taps",
    type: "shoulder-taps",
    name: "shoulder taps",
    side: null,
    cue: "high plank, alternate tapping opposite shoulder while keeping hips steady",
  },
  {
    id: "plank-push-ups",
    type: "plank-push-ups",
    name: "plank push ups",
    side: null,
    cue: "press from forearms up to hands one arm at a time, then lower back down",
  },
  {
    id: "plank",
    type: "plank",
    name: "plank",
    side: null,
    cue: "elbows under shoulders, brace core, hold a flat steady line",
  },
  {
    id: "side-plank-l",
    type: "side-plank",
    name: "side plank",
    side: "left",
    cue: "left forearm down, stack feet, drive hips up and hold strong",
  },
  {
    id: "side-plank-r",
    type: "side-plank",
    name: "side plank",
    side: "right",
    cue: "right forearm down, stack feet, drive hips up and hold strong",
  },
  {
    id: "side-hip-dips-l",
    type: "side-hip-dips",
    name: "side hip dips",
    side: "left",
    cue: "left side plank, lower hips toward the mat and press back up",
  },
  {
    id: "side-hip-dips-r",
    type: "side-hip-dips",
    name: "side hip dips",
    side: "right",
    cue: "right side plank, lower hips toward the mat and press back up",
  },
  {
    id: "reach-throughs-l",
    type: "reach-throughs",
    name: "reach throughs",
    side: "left",
    cue: "left side plank, thread top arm underneath your ribs, then open skyward",
  },
  {
    id: "reach-throughs-r",
    type: "reach-throughs",
    name: "reach throughs",
    side: "right",
    cue: "right side plank, thread top arm underneath your ribs, then open skyward",
  },
];

const STORAGE_KEY = "benson_abs_settings_v1";
const ACCENTS = {
  idle: "#52c48a",
  work: "#52c48a",
  rest: "#e5a84b",
  prep: "#e5a84b",
  paused: "#7f95c9",
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { workSec: 30, restSec: 5, sound: true };
    const parsed = JSON.parse(raw);
    return {
      workSec: clampInt(parsed.workSec, 5, 180, 30),
      restSec: clampInt(parsed.restSec, 0, 60, 5),
      sound: parsed.sound !== false,
    };
  } catch {
    return { workSec: 30, restSec: 5, sound: true };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors in private mode
  }
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(val, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// ---- Web Audio synthesizer (zero external audio files) ----
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  unlock() {
    if (!this.enabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  tone(freq, duration, startOffset = 0, gainVal = 0.14, type = "sine") {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  tick() {
    this.tone(660, 0.08, 0, 0.1, "triangle");
  }

  go() {
    this.tone(784, 0.11, 0, 0.14, "triangle");
    this.tone(1046.5, 0.18, 0.09, 0.16, "triangle");
  }

  rest() {
    this.tone(523.25, 0.14, 0, 0.12, "sine");
    this.tone(440, 0.18, 0.1, 0.1, "sine");
  }

  roundDone() {
    this.tone(523.25, 0.12, 0, 0.12, "triangle");
    this.tone(659.25, 0.12, 0.1, 0.12, "triangle");
    this.tone(783.99, 0.24, 0.2, 0.14, "triangle");
  }
}

// ---- Screen Wake Lock ----
let wakeLockSentinel = null;
async function requestWakeLock() {
  if (!("wakeLock" in navigator) || wakeLockSentinel) return;
  try {
    wakeLockSentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel.addEventListener("release", () => {
      wakeLockSentinel = null;
    });
  } catch {
    // unsupported or denied
  }
}

function releaseWakeLock() {
  if (wakeLockSentinel) {
    wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
  }
}

// ---- DOM elements ----
const appEl = document.querySelector(".app");
const roundPillEl = document.getElementById("round-pill");
const soundBtn = document.getElementById("sound-btn");
const settingsBtn = document.getElementById("settings-btn");
const settingsPanel = document.getElementById("settings-panel");
const workInput = document.getElementById("work-input");
const restInput = document.getElementById("rest-input");
const defaultsBtn = document.getElementById("defaults-btn");

const phaseBadgeEl = document.getElementById("phase-badge");
const stepCounterEl = document.getElementById("step-counter");
const exerciseNameEl = document.getElementById("exercise-name");
const sideBadgeEl = document.getElementById("side-badge");
const exerciseCueEl = document.getElementById("exercise-cue");
const demoSvg = document.getElementById("demo-svg");

const timerReadoutEl = document.getElementById("timer-readout");
const progressFillEl = document.getElementById("progress-fill");
const upNextLabelEl = document.querySelector(".up-next-label");
const upNextNameEl = document.getElementById("up-next-name");

const prevBtn = document.getElementById("prev-btn");
const toggleBtn = document.getElementById("toggle-btn");
const toggleLabelEl = document.getElementById("toggle-label");
const nextBtn = document.getElementById("next-btn");
const elapsedStatEl = document.getElementById("elapsed-stat");
const resetBtn = document.getElementById("reset-btn");

const circuitMetaEl = document.getElementById("circuit-meta");
const circuitListEl = document.getElementById("circuit-list");

// ---- App state ----
const settings = loadSettings();
const sound = new SoundEngine();
sound.enabled = settings.sound;
const demo = createDemoRenderer(demoSvg);

const state = {
  phase: "idle", // "idle" | "prep" | "work" | "rest"
  paused: false,
  index: 0,
  round: 1,
  remainingMs: settings.workSec * 1000,
  durationMs: settings.workSec * 1000,
  elapsedMs: 0,
  lastFrameAt: 0,
  lastWholeSec: settings.workSec,
};

function labelWithSide(item) {
  return item.side ? `${item.name} (${item.side})` : item.name;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function formatRoundDuration() {
  const totalSec = CIRCUIT.length * (settings.workSec + settings.restSec);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const dur = secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${dur} / round · loops forever`;
}

// ---- Render UI ----
function buildCircuitList() {
  circuitListEl.innerHTML = "";
  CIRCUIT.forEach((item, i) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "circuit-item";
    btn.dataset.index = String(i);

    const left = document.createElement("span");
    left.className = "circuit-item-left";

    const num = document.createElement("span");
    num.className = "circuit-num";
    num.textContent = String(i + 1).padStart(2, "0");

    const name = document.createElement("span");
    name.className = "circuit-item-name";
    name.textContent = item.name;

    left.append(num, name);
    if (item.side) {
      const tag = document.createElement("span");
      tag.className = "circuit-tag";
      tag.textContent = item.side;
      left.append(tag);
    }

    const dur = document.createElement("span");
    dur.className = "circuit-dur";
    dur.textContent = `${settings.workSec}s`;

    btn.append(left, dur);
    btn.addEventListener("click", () => jumpToExercise(i));
    li.append(btn);
    circuitListEl.append(li);
  });
  circuitMetaEl.textContent = formatRoundDuration();
}

function syncUI() {
  const current = CIRCUIT[state.index];
  const nextIndex = (state.index + 1) % CIRCUIT.length;
  const nextItem = CIRCUIT[nextIndex];

  appEl.dataset.phase = state.phase;
  appEl.dataset.paused = state.paused ? "true" : "false";

  roundPillEl.textContent = `round ${state.round}`;
  stepCounterEl.textContent = `${state.index + 1} / ${CIRCUIT.length}`;
  exerciseNameEl.textContent = current.name;
  exerciseCueEl.textContent = current.cue;

  if (current.side) {
    sideBadgeEl.textContent = `${current.side} side`;
    sideBadgeEl.hidden = false;
  } else {
    sideBadgeEl.hidden = true;
  }

  if (state.paused) {
    phaseBadgeEl.textContent = "paused";
    toggleLabelEl.textContent = "resume";
  } else if (state.phase === "idle") {
    phaseBadgeEl.textContent = "ready";
    toggleLabelEl.textContent = "start";
  } else if (state.phase === "prep") {
    phaseBadgeEl.textContent = "get ready";
    toggleLabelEl.textContent = "pause";
  } else if (state.phase === "rest") {
    phaseBadgeEl.textContent = "up next · switch";
    toggleLabelEl.textContent = "pause";
  } else {
    phaseBadgeEl.textContent = "work";
    toggleLabelEl.textContent = "pause";
  }

  if (state.phase === "rest" || state.phase === "prep") {
    upNextLabelEl.textContent = "starting";
    upNextNameEl.textContent = labelWithSide(current);
  } else {
    upNextLabelEl.textContent = nextIndex === 0 ? `round ${state.round + 1}` : "next";
    upNextNameEl.textContent = labelWithSide(nextItem);
  }

  const wholeSec = Math.max(0, Math.ceil(state.remainingMs / 1000));
  timerReadoutEl.textContent = String(wholeSec);

  const frac = state.durationMs > 0 ? Math.max(0, Math.min(1, state.remainingMs / state.durationMs)) : 0;
  progressFillEl.style.transform = `scaleX(${frac})`;

  elapsedStatEl.textContent = `total ${formatClock(state.elapsedMs / 1000)}`;

  demo.setExercise(current.type, current.side);
  demo.setAccent(state.paused ? ACCENTS.paused : ACCENTS[state.phase]);

  // Update circuit list states
  const items = circuitListEl.querySelectorAll(".circuit-item");
  items.forEach((btn, idx) => {
    btn.classList.toggle("is-active", idx === state.index);
    btn.classList.toggle("is-done", state.phase !== "idle" && idx < state.index);
  });

  // Keep sound button synced
  soundBtn.setAttribute("aria-pressed", sound.enabled ? "true" : "false");
  soundBtn.title = sound.enabled ? "Sound on (M)" : "Sound muted (M)";
}

function popTimer() {
  timerReadoutEl.classList.remove("tick-pop");
  void timerReadoutEl.offsetWidth;
  timerReadoutEl.classList.add("tick-pop");
  setTimeout(() => timerReadoutEl.classList.remove("tick-pop"), 130);
}

// ---- State transitions ----
function enterPhase(phase, durationSec) {
  state.phase = phase;
  state.durationMs = Math.max(0, durationSec) * 1000;
  state.remainingMs = state.durationMs;
  state.lastWholeSec = Math.ceil(state.remainingMs / 1000);
}

function advancePhase() {
  if (state.phase === "prep" || state.phase === "rest") {
    enterPhase("work", settings.workSec);
    sound.go();
    popTimer();
    syncUI();
    return;
  }

  if (state.phase === "work") {
    const wrapped = state.index + 1 >= CIRCUIT.length;
    state.index = wrapped ? 0 : state.index + 1;
    if (wrapped) {
      state.round += 1;
    }

    if (settings.restSec > 0) {
      enterPhase("rest", settings.restSec);
      if (wrapped) sound.roundDone();
      else sound.rest();
    } else {
      enterPhase("work", settings.workSec);
      if (wrapped) sound.roundDone();
      else sound.go();
    }
    popTimer();
    syncUI();
  }
}

function startOrToggle() {
  sound.unlock();

  if (state.phase === "idle") {
    state.paused = false;
    state.lastFrameAt = performance.now();
    if (settings.restSec > 0) {
      enterPhase("prep", settings.restSec);
      sound.tick();
    } else {
      enterPhase("work", settings.workSec);
      sound.go();
    }
    requestWakeLock();
    syncUI();
    return;
  }

  state.paused = !state.paused;
  if (!state.paused) {
    state.lastFrameAt = performance.now();
    requestWakeLock();
  } else {
    releaseWakeLock();
  }
  syncUI();
}

function jumpToExercise(targetIndex) {
  sound.unlock();
  state.index = ((targetIndex % CIRCUIT.length) + CIRCUIT.length) % CIRCUIT.length;

  if (state.phase === "idle") {
    enterPhase("idle", settings.workSec);
  } else {
    enterPhase("work", settings.workSec);
    if (!state.paused) {
      state.lastFrameAt = performance.now();
      sound.go();
    }
  }
  syncUI();
}

function stepForward() {
  sound.unlock();
  if (state.phase === "prep" || state.phase === "rest") {
    // Skipping a rest/prep jumps straight into the work interval
    enterPhase("work", settings.workSec);
    if (!state.paused) {
      state.lastFrameAt = performance.now();
      sound.go();
    }
    syncUI();
    return;
  }

  const wrapped = state.index + 1 >= CIRCUIT.length;
  state.index = wrapped ? 0 : state.index + 1;
  if (wrapped && state.phase !== "idle") {
    state.round += 1;
  }
  enterPhase(state.phase === "idle" ? "idle" : "work", settings.workSec);
  if (state.phase !== "idle" && !state.paused) {
    state.lastFrameAt = performance.now();
    sound.go();
  }
  syncUI();
}

function stepBackward() {
  sound.unlock();
  // If >3s into a work interval, restart current interval; otherwise go to previous move
  if (state.phase === "work" && state.durationMs - state.remainingMs > 3000) {
    enterPhase("work", settings.workSec);
    if (!state.paused) state.lastFrameAt = performance.now();
    syncUI();
    return;
  }

  if (state.index > 0) {
    state.index -= 1;
  } else {
    state.index = CIRCUIT.length - 1;
    if (state.round > 1) state.round -= 1;
  }
  enterPhase(state.phase === "idle" ? "idle" : "work", settings.workSec);
  if (state.phase !== "idle" && !state.paused) {
    state.lastFrameAt = performance.now();
  }
  syncUI();
}

function resetWorkout() {
  state.paused = false;
  state.index = 0;
  state.round = 1;
  state.elapsedMs = 0;
  enterPhase("idle", settings.workSec);
  releaseWakeLock();
  syncUI();
}

// ---- Drift-free timer loop ----
function tickLoop(now) {
  if (state.phase !== "idle" && !state.paused) {
    const dt = Math.min(250, Math.max(0, now - state.lastFrameAt));
    state.lastFrameAt = now;
    state.remainingMs -= dt;
    if (state.phase === "work") {
      state.elapsedMs += dt;
    }

    const wholeSec = Math.max(0, Math.ceil(state.remainingMs / 1000));
    if (wholeSec !== state.lastWholeSec) {
      state.lastWholeSec = wholeSec;
      if (wholeSec >= 1 && wholeSec <= 3) {
        sound.tick();
        popTimer();
      }
    }

    if (state.remainingMs <= 0) {
      advancePhase();
    } else {
      timerReadoutEl.textContent = String(wholeSec);
      const frac = state.durationMs > 0 ? Math.max(0, Math.min(1, state.remainingMs / state.durationMs)) : 0;
      progressFillEl.style.transform = `scaleX(${frac})`;
      elapsedStatEl.textContent = `total ${formatClock(state.elapsedMs / 1000)}`;
    }
  }
  requestAnimationFrame(tickLoop);
}

// ---- Settings handlers ----
function applySettings(newWork, newRest) {
  settings.workSec = clampInt(newWork, 5, 180, 30);
  settings.restSec = clampInt(newRest, 0, 60, 5);
  workInput.value = String(settings.workSec);
  restInput.value = String(settings.restSec);
  saveSettings(settings);

  if (state.phase === "idle") {
    enterPhase("idle", settings.workSec);
  }
  buildCircuitList();
  syncUI();
}

toggleBtn.addEventListener("click", startOrToggle);
nextBtn.addEventListener("click", stepForward);
prevBtn.addEventListener("click", stepBackward);
resetBtn.addEventListener("click", resetWorkout);

soundBtn.addEventListener("click", () => {
  sound.enabled = !sound.enabled;
  settings.sound = sound.enabled;
  saveSettings(settings);
  if (sound.enabled) {
    sound.unlock();
    sound.tick();
  }
  syncUI();
});

settingsBtn.addEventListener("click", () => {
  const open = settingsPanel.hidden;
  settingsPanel.hidden = !open;
  settingsBtn.setAttribute("aria-expanded", open ? "true" : "false");
});

workInput.addEventListener("change", () => applySettings(workInput.value, settings.restSec));
restInput.addEventListener("change", () => applySettings(settings.workSec, restInput.value));

document.querySelectorAll(".step-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const kind = btn.dataset.adjust;
    const delta = Number.parseInt(btn.dataset.delta, 10);
    if (kind === "work") applySettings(settings.workSec + delta, settings.restSec);
    else applySettings(settings.workSec, settings.restSec + delta);
  });
});

defaultsBtn.addEventListener("click", () => applySettings(30, 5));

// Keyboard shortcuts
document.addEventListener("keydown", (e) => {
  if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
  if (e.code === "Space") {
    e.preventDefault();
    startOrToggle();
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    stepForward();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepBackward();
  } else if (e.key === "m" || e.key === "M") {
    soundBtn.click();
  } else if (e.key === "r" || e.key === "R") {
    resetWorkout();
  }
});

// Re-acquire wake lock when returning to tab
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.phase !== "idle" && !state.paused) {
    state.lastFrameAt = performance.now();
    requestWakeLock();
  }
});

// ---- Init ----
workInput.value = String(settings.workSec);
restInput.value = String(settings.restSec);
buildCircuitList();
syncUI();
requestAnimationFrame(tickLoop);
