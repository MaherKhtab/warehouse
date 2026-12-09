"use client";
// اختيار القطاعات محفوظ محلياً (localStorage) — يعمل دون اتصال.
// الربط مع جدول tenants (updateTenantSectors) يأتي مع طبقة المصادقة في المرحلة التالية.
import { useSyncExternalStore } from "react";
import { isSectorId, type SectorId } from "@/core/presets";

export interface SectorConfig {
  readonly sectors: readonly SectorId[];
  readonly primary: SectorId;
}

const KEY = "warehouse.sector-config.v1";
const DEFAULT_CONFIG: SectorConfig = { sectors: ["clothes"], primary: "clothes" };

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: SectorConfig = DEFAULT_CONFIG;

function parse(raw: string | null): SectorConfig {
  if (!raw) return DEFAULT_CONFIG;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return DEFAULT_CONFIG;
    const { sectors, primary } = data as { sectors?: unknown; primary?: unknown };
    const valid = Array.isArray(sectors) ? sectors.filter(isSectorId) : [];
    if (valid.length === 0 || !isSectorId(primary) || !valid.includes(primary)) return DEFAULT_CONFIG;
    return { sectors: valid, primary };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function getSnapshot(): SectorConfig {
  const raw = window.localStorage.getItem(KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  return cached;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveSectorConfig(config: SectorConfig): void {
  window.localStorage.setItem(KEY, JSON.stringify(config));
  listeners.forEach((l) => l());
}

export function useSectorConfig(): SectorConfig {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_CONFIG);
}
