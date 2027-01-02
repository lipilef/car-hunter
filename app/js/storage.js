/**
 * Adaptador de armazenamento client-side first (localStorage) com suporte
 * plugável para sincronização com Cloudflare D1 (/api/cars).
 */

import { DEFAULT_BUDGET } from "./data.js";

const KEYS = {
  cars: "car_hunter_rs_saved_cars_v1",
  checklist: "car_hunter_rs_checklist_v1",
  checklistMeta: "car_hunter_rs_checklist_meta_v1",
  settings: "car_hunter_rs_settings_v1",
  visionUsage: "car_hunter_rs_vision_usage_v1",
  visionCache: "car_hunter_rs_vision_cache_v1",
};

const MAX_VISION_CACHE_ENTRIES = 30;

const DEFAULT_SETTINGS = {
  budget: DEFAULT_BUDGET,
  storageMode: "local", // "local" | "cloudflare"
  geminiApiKey: "",
  appWriteToken: "",
  dailyVisionLimit: 10,
};

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(KEYS.settings, {}) };
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  writeJson(KEYS.settings, next);
  return next;
}

export function loadChecklistState() {
  return readJson(KEYS.checklist, {});
}

export function saveChecklistState(state) {
  writeJson(KEYS.checklist, state);
}

export function loadChecklistMeta() {
  return {
    vehicle: "",
    plateStore: "",
    notes: "",
    ...readJson(KEYS.checklistMeta, {}),
  };
}

export function saveChecklistMeta(partial) {
  const next = { ...loadChecklistMeta(), ...partial };
  writeJson(KEYS.checklistMeta, next);
  return next;
}

/* ========================= CONTROLE DE TOKENS / CACHE VISION ========================= */
export function loadVisionUsage() {
  const today = todayKey();
  const stored = readJson(KEYS.visionUsage, null);
  if (!stored || stored.date !== today) {
    return { date: today, calls: 0, tokens: 0, cacheHits: 0 };
  }
  return {
    date: today,
    calls: Number(stored.calls) || 0,
    tokens: Number(stored.tokens) || 0,
    cacheHits: Number(stored.cacheHits) || 0,
  };
}

export function recordVisionUsage({ tokens = 0, cacheHit = false } = {}) {
  const current = loadVisionUsage();
  const next = cacheHit
    ? { ...current, cacheHits: current.cacheHits + 1 }
    : {
        ...current,
        calls: current.calls + 1,
        tokens: current.tokens + Math.max(0, Number(tokens) || 0),
      };
  writeJson(KEYS.visionUsage, next);
  return next;
}

export function resetTodayVisionUsage() {
  const fresh = { date: todayKey(), calls: 0, tokens: 0, cacheHits: 0 };
  writeJson(KEYS.visionUsage, fresh);
  return fresh;
}

export function getCachedVisionResult(hash) {
  if (!hash) return null;
  const entries = readJson(KEYS.visionCache, []);
  if (!Array.isArray(entries)) return null;
  const found = entries.find((item) => item && item.hash === hash);
  return found ? found.data : null;
}

export function setCachedVisionResult(hash, data) {
  if (!hash || !data || typeof data !== "object") return;
  const existing = readJson(KEYS.visionCache, []);
  const list = Array.isArray(existing) ? existing.filter((item) => item && item.hash !== hash) : [];
  list.unshift({ hash, data, ts: Date.now() });
  writeJson(KEYS.visionCache, list.slice(0, MAX_VISION_CACHE_ENTRIES));
}

export function clearVisionCache() {
  writeJson(KEYS.visionCache, []);
}

export function getVisionCacheCount() {
  const entries = readJson(KEYS.visionCache, []);
  return Array.isArray(entries) ? entries.length : 0;
}

export async function listSavedCars() {
  const settings = loadSettings();
  const localCars = readJson(KEYS.cars, []);
  if (settings.storageMode !== "cloudflare") {
    return { source: "local", cars: localCars };
  }
  try {
    const resp = await fetch("/api/cars", { headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    const remoteCars = Array.isArray(payload.cars) ? payload.cars : [];
    writeJson(KEYS.cars, remoteCars);
    return { source: "cloudflare", cars: remoteCars };
  } catch (err) {
    return { source: "local-fallback", cars: localCars, warning: err.message };
  }
}

export async function saveCarEntry(car) {
  const settings = loadSettings();
  const entry = {
    id: car.id || `car-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: car.createdAt || new Date().toISOString(),
    ...car,
  };
  const current = readJson(KEYS.cars, []);
  const next = [entry, ...current.filter((c) => c.id !== entry.id)];
  writeJson(KEYS.cars, next);

  if (settings.storageMode === "cloudflare") {
    try {
      const headers = { "Content-Type": "application/json" };
      if (settings.appWriteToken) headers["X-App-Token"] = settings.appWriteToken;
      await fetch("/api/cars", {
        method: "POST",
        headers,
        body: JSON.stringify(entry),
      });
    } catch {
      // Mantém salvo localmente mesmo se offline
    }
  }
  return entry;
}

export async function deleteCarEntry(id) {
  const settings = loadSettings();
  const current = readJson(KEYS.cars, []);
  writeJson(
    KEYS.cars,
    current.filter((c) => c.id !== id)
  );

  if (settings.storageMode === "cloudflare") {
    try {
      const headers = {};
      if (settings.appWriteToken) headers["X-App-Token"] = settings.appWriteToken;
      await fetch(`/api/cars?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers,
      });
    } catch {
      // Ignora erro de rede; remoção local já foi aplicada
    }
  }
}

export function exportBackupJson() {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: 1,
      savedCars: readJson(KEYS.cars, []),
      checklist: loadChecklistState(),
      checklistMeta: loadChecklistMeta(),
      settings: { ...loadSettings(), geminiApiKey: "" }, // Não exporta chave de API por segurança
    },
    null,
    2
  );
}

export function importBackupJson(rawText) {
  const parsed = JSON.parse(rawText);
  if (Array.isArray(parsed.savedCars)) writeJson(KEYS.cars, parsed.savedCars);
  if (parsed.checklist && typeof parsed.checklist === "object") writeJson(KEYS.checklist, parsed.checklist);
  if (parsed.checklistMeta && typeof parsed.checklistMeta === "object") {
    saveChecklistMeta({
      vehicle: String(parsed.checklistMeta.vehicle || ""),
      plateStore: String(parsed.checklistMeta.plateStore || ""),
      notes: String(parsed.checklistMeta.notes || ""),
    });
  }
  if (parsed.settings && typeof parsed.settings === "object") {
    const current = loadSettings();
    saveSettings({
      budget: parsed.settings.budget || current.budget,
      storageMode: parsed.settings.storageMode || current.storageMode,
    });
  }
}
