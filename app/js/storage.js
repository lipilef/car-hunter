/**
 * Adaptador de armazenamento client-side first (localStorage) com suporte
 * plugável para sincronização com Cloudflare D1 (/api/cars).
 */

import { DEFAULT_BUDGET } from "./data.js";

const KEYS = {
  cars: "car_hunter_rs_saved_cars_v1",
  checklist: "car_hunter_rs_checklist_v1",
  settings: "car_hunter_rs_settings_v1",
};

const DEFAULT_SETTINGS = {
  budget: DEFAULT_BUDGET,
  storageMode: "local", // "local" | "cloudflare"
  geminiApiKey: "",
  appWriteToken: "",
};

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
  if (parsed.settings && typeof parsed.settings === "object") {
    const current = loadSettings();
    saveSettings({
      budget: parsed.settings.budget || current.budget,
      storageMode: parsed.settings.storageMode || current.storageMode,
    });
  }
}
