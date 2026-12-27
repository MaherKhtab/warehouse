"use client";
// وضع التشغيل الميداني: أقل نقرات ممكنة. امسح (أو قل) ← الكمية ← تأكيد.
// نفس طابور الجهاز (Outbox) ومفتاح idempotency: يعمل دون اتصال ولا يكرر الحركة عند المزامنة.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { resolveScan } from "@/core/barcode/scan";
import type { StockableVariant } from "@/core/services/catalog";
import { useOutbox } from "@/lib/offline/outbox-client";
import type { MovementPayload, OutboxMovementKind } from "@/lib/offline/types";
import { playCue } from "@/lib/sound";
import { interpretVoice } from "@/lib/voice/interpret";
import { CameraScanner } from "@/components/scan/CameraScanner";
import { SyncIndicator } from "@/components/offline/SyncIndicator";
import { Picker } from "@/components/ui/Picker";
import { VoiceInput } from "@/components/voice/VoiceInput";
import { numberText } from "@/lib/numbers";

export interface FloorUom {
  variantId: string;
  label: string;
  factor: number;
  barcode: string | null;
}

export interface FloorLocation {
  id: string;
  code: string;
  path: string;
  name: string;
}

type FloorKind = Extract<OutboxMovementKind, "receipt" | "issue" | "transfer" | "count">;

const KINDS: { value: FloorKind; label: string; tone: string }[] = [
  { value: "receipt", label: "استلام", tone: "bg-emerald-500" },
  { value: "issue", label: "صرف", tone: "bg-rose-500" },
  { value: "transfer", label: "نقل", tone: "bg-sky-500" },
  { value: "count", label: "جرد", tone: "bg-violet-500" },
];

interface Recent {
  key: string;
  text: string;
  status: "ok" | "queued" | "error";
}

export function FloorConsole({
  variants,
  uoms = [],
  locations,
  userId,
  tenantId,
  storeName,
}: {
  variants: readonly StockableVariant[];
  /** وحدات القياس: مسح باركود الكرتون يختار الصنف والوحدة، والكمية تُضرب في المعامل قبل التسجيل. */
  uoms?: readonly FloorUom[];
  locations: readonly FloorLocation[];
  userId: string;
  tenantId: string;
  storeName: string;
}) {
  const { manager } = useOutbox(userId, tenantId);
  const [kind, setKind] = useState<FloorKind>("receipt");
  const [variantId, setVariantId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [toLocationId, setToLocationId] = useState<string | null>(null);
  const [qty, setQty] = useState("1");
  const [lot, setLot] = useState("");
  const [serial, setSerial] = useState("");
  const [uom, setUom] = useState<FloorUom | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string; tick: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const scanRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scanRef.current?.focus();
  }, [kind]);

  const variant = variants.find((v) => v.id === variantId);
  const loc = locations.find((l) => l.id === locationId);
  const toLoc = locations.find((l) => l.id === toLocationId);
  const needTo = kind === "transfer";
  const variantUoms = variant ? uoms.filter((u) => u.variantId === variant.id) : [];
  const factor = uom && uom.variantId === variant?.id ? uom.factor : 1;
  // الدفتر يسجل الوحدة الأساسية دائماً
  const baseQty = String(Math.round(Number(qty) * factor * 10_000) / 10_000);
  const ready = Boolean(variant && loc && (!needTo || toLoc) && Number(qty) >= 0 && (!variant?.trackLot || lot) && (!variant?.trackSerial || serial));

  const items = useMemo(() => variants.map((v) => ({ value: v.id, label: v.fullName, hint: v.sku, codes: [v.sku, v.barcode] })), [variants]);
  const places = useMemo(() => locations.map((l) => ({ value: l.id, label: l.name, hint: l.path, codes: [l.code, l.path] })), [locations]);
  const spoken = useMemo(
    () => ({ variants: variants.map((v) => ({ id: v.id, sku: v.sku, label: v.fullName })), locations: locations.map((l) => ({ id: l.id, code: l.code, path: l.path, name: l.name })) }),
    [locations, variants],
  );

  function say(ok: boolean, text: string) {
    setMessage({ ok, text, tick: Date.now() });
  }

  function applyScan(raw: string) {
    const caseCode = uoms.find((u) => u.barcode && u.barcode === raw.trim());
    if (caseCode) {
      playCue("scan");
      setVariantId(caseCode.variantId);
      setUom(caseCode);
      setQty("1");
      say(true, `${caseCode.label} × ${caseCode.factor}`);
      return;
    }
    const r = resolveScan(raw, {
      variants: variants.map((v) => ({ id: v.id, sku: v.sku, barcode: v.barcode, label: v.fullName })),
      locations: locations.map((l) => ({ id: l.id, code: l.code, path: l.path })),
    });
    if (r.type === "variant") {
      playCue("scan");
      setVariantId(r.variant.id);
      setUom(null);
      if (r.lotCode) setLot(r.lotCode);
      if (r.serialNumber) {
        setSerial(r.serialNumber);
        setQty("1");
      }
      say(true, r.variant.label);
    } else if (r.type === "location") {
      playCue("scan");
      if (needTo && locationId && !toLocationId) setToLocationId(r.location.id);
      else {
        setLocationId(r.location.id);
        if (needTo) setToLocationId(null);
      }
      say(true, locations.find((l) => l.id === r.location.id)?.name ?? r.location.path);
    } else {
      playCue("error");
      say(false, `رمز غير معروف: ${r.code}`);
    }
  }

  function onScanKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = e.currentTarget.value;
    e.currentTarget.value = "";
    if (v.trim()) applyScan(v);
    else if (ready) void confirm();
  }

  function applyVoice(transcript: string) {
    const intent = interpretVoice(transcript, spoken);
    if (intent.kind && intent.kind !== "return_in") setKind(intent.kind);
    if (intent.variant) setVariantId(intent.variant.id);
    if (intent.fromLocationId) {
      setLocationId(intent.fromLocationId);
      setToLocationId(intent.toLocationId ?? null);
    } else if (intent.locationId) setLocationId(intent.locationId);
    if (intent.quantity !== undefined) setQty(String(intent.quantity));
  }

  /** ما فُهم من الجملة، قبل أن يُطبَّق. */
  function describe(transcript: string) {
    const i = interpretVoice(transcript, spoken);
    const place = (id?: string) => locations.find((l) => l.id === id)?.name;
    const parts = [
      i.kind && KINDS.find((k) => k.value === i.kind)?.label,
      i.quantity !== undefined && String(i.quantity),
      i.variant?.label,
      i.fromLocationId ? `من ${place(i.fromLocationId)} إلى ${place(i.toLocationId)}` : i.locationId && place(i.locationId),
    ].filter(Boolean);
    return parts.length ? <p>{parts.join(" · ")}</p> : null;
  }

  function reset() {
    setVariantId(null);
    setUom(null);
    setQty("1");
    setLot("");
    setSerial("");
    if (kind === "transfer") setToLocationId(null);
    scanRef.current?.focus();
  }

  async function confirm() {
    if (!ready || busy || !variant || !loc) return;
    const payload: MovementPayload = { kind, variantId: variant.id };
    if (kind === "transfer") {
      payload.fromLocationId = loc.id;
      payload.toLocationId = toLoc?.id;
    } else payload.locationId = loc.id;
    if (kind === "count") payload.counted = baseQty;
    else payload.quantity = baseQty;
    if (lot) payload.lotCode = lot;
    if (serial) payload.serialNumber = serial;
    const label = KINDS.find((k) => k.value === kind)?.label ?? kind;
    const route = kind === "transfer" ? `${loc.path} ← ${toLoc?.path}` : loc.path;
    setBusy(true);
    try {
      const { entry, direct } = await manager.enqueue(payload, { kindLabel: label, item: variant.fullName, route, quantity: baseQty });
      const status = entry?.status ?? (direct?.status === "synced" ? "synced" : "failed");
      const text = `${label} ${factor > 1 ? `${qty} ${uom?.label} = ${baseQty}` : qty} × ${variant.fullName} · ${kind === "transfer" ? `${loc.name} ← ${toLoc?.name}` : loc.name}`;
      if (status === "synced") {
        playCue("success");
        setRecent((r) => [{ key: String(Date.now()), text, status: "ok" as const }, ...r].slice(0, 6));
        say(true, "تم ✓");
        reset();
      } else if (status === "pending" || status === "syncing") {
        playCue("queued");
        setRecent((r) => [{ key: String(Date.now()), text, status: "queued" as const }, ...r].slice(0, 6));
        say(true, "حُفظت على الجهاز، وتُرسل وحدها عند الاتصال");
        reset();
      } else {
        const m = entry?.lastError?.message ?? (direct?.status === "rejected" ? direct.error.message : "تعذر التسجيل");
        if (entry) await manager.dismiss(entry.idempotencyKey);
        playCue("error");
        say(false, m);
      }
    } finally {
      setBusy(false);
    }
  }

  const step = (d: number) => setQty((q) => String(Math.max(0, Math.round((Number(q) || 0) + d))));
  // بوابة إلى body: حركة دخول الصفحة (transform) تجعل أسلافها حاوية لعناصر fixed فتحبس الشاشة الكاملة داخلها
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-night text-white">
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <Link href="/" className="rounded-xl px-3 py-2 text-sm text-ink-600 ring-1 ring-white/15 hover:bg-white/5">
          خروج
        </Link>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">وضع التشغيل الميداني</p>
          <p className="truncate text-xs text-ink-400">{storeName}</p>
        </div>
        <span className="ms-auto">
          <SyncIndicator userId={userId} tenantId={tenantId} />
        </span>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 space-y-4 p-4">
        <div role="radiogroup" aria-label="نوع الحركة" className="grid grid-cols-4 gap-2">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              role="radio"
              aria-checked={kind === k.value}
              onClick={() => {
                setKind(k.value);
                setToLocationId(null);
              }}
              className={`rounded-2xl py-4 text-base font-bold transition-[transform,background-color] duration-150 active:scale-95 motion-reduce:active:scale-100 ${
                kind === k.value ? `${k.tone} text-night shadow-lift` : "bg-white/5 text-ink-600 ring-1 ring-white/10"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="relative min-w-0 flex-1">
            <input
              ref={scanRef}
              onKeyDown={onScanKey}
              autoComplete="off"
              aria-label="مسح"
              placeholder="امسح الصنف ثم الموقع"
              className="w-full rounded-2xl border-2 border-dashed border-brand-400/60 bg-white/5 px-4 py-4 text-lg text-white placeholder:text-ink-400 focus:border-brand-400 focus:outline-none"
            />
            {message ? <span key={message.tick} aria-hidden="true" className={`scan-flash pointer-events-none absolute inset-0 rounded-2xl ${message.ok ? "ok" : "bad"}`} /> : null}
          </span>
          <CameraScanner onCode={applyScan} />
        </div>
        <div className="rounded-2xl bg-paper p-3 text-ink-900 [&_p]:text-ink-600">
          <VoiceInput label="قل الحركة" hint="«استلام عشرين شريط تغليف في منطقة الاستلام»" describe={describe} onConfirm={applyVoice} />
        </div>
        <p role="status" aria-live="polite" className={`min-h-6 text-center text-sm ${message?.ok === false ? "text-rose-300" : "text-emerald-300"}`}>
          {message ? (
            <span key={message.tick} className={`inline-block ${message.ok ? "feedback-in" : "shake"}`}>
              {message.text}
            </span>
          ) : null}
        </p>

        {/* ما مُسح يظهر هنا، ومن لا قارئ معه يكتب الاسم أو يقوله */}
        <div className="grid gap-2">
          {[
            { k: "الصنف", v: variantId, options: items, set: (v: string) => { setVariantId(v || null); setUom(null); } },
            { k: needTo ? "من" : "الموقع", v: locationId, options: places, set: (v: string) => setLocationId(v || null) },
            ...(needTo ? [{ k: "إلى", v: toLocationId, options: places, set: (v: string) => setToLocationId(v || null) }] : []),
          ].map((row) => (
            <div key={row.k} className={`flex items-center gap-3 rounded-2xl py-2 pe-2 ps-4 ring-1 ${row.v ? "bg-white/[0.07] ring-brand-400/40" : "bg-white/[0.03] ring-white/10"}`}>
              <span className="w-12 shrink-0 text-xs text-ink-500">{row.k}</span>
              <Picker options={row.options} native={0} value={row.v ?? ""} onChange={row.set} label={row.k} placeholder="امسح أو اكتب أو قل" className="min-w-0 flex-1" />
            </div>
          ))}
        </div>

        {variant?.trackLot ? (
          <input value={lot} onChange={(e) => setLot(e.target.value)} placeholder="التشغيلة" aria-label="التشغيلة" className="ltr-value w-full rounded-2xl bg-white/5 px-4 py-3 ring-1 ring-white/15" />
        ) : null}
        {variant?.trackSerial ? (
          <input value={serial} onChange={(e) => setSerial(e.target.value)} placeholder="الرقم التسلسلي" aria-label="الرقم التسلسلي" className="ltr-value w-full rounded-2xl bg-white/5 px-4 py-3 ring-1 ring-white/15" />
        ) : null}

        {variantUoms.length > 0 ? (
          <div role="radiogroup" aria-label="وحدة القياس" className="flex flex-wrap gap-2">
            {[{ variantId: variant?.id ?? "", label: "حبة", factor: 1, barcode: null } as FloorUom, ...variantUoms].map((u) => {
              const on = (u.factor === 1 && !uom) || (uom !== null && uom.factor === u.factor && uom.variantId === u.variantId);
              return (
                <button
                  key={u.factor}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setUom(u.factor === 1 ? null : u)}
                  className={`rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${on ? "bg-brand-400 text-night" : "bg-white/5 text-ink-600 ring-1 ring-white/15"}`}
                >
                  {u.label}
                  {u.factor > 1 ? <span className="ltr-value ms-1 text-xs opacity-80">×{u.factor}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <button type="button" onClick={() => step(-1)} aria-label="إنقاص" className="size-16 rounded-2xl bg-white/5 text-3xl ring-1 ring-white/15 active:scale-95 motion-reduce:active:scale-100">
            −
          </button>
          <input
            value={qty}
            onChange={(e) => setQty(numberText(e.target.value).replace(/[^\d.]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") void confirm();
            }}
            inputMode="decimal"
            aria-label={kind === "count" ? "الكمية المعدودة" : "الكمية"}
            className="ltr-value h-16 min-w-0 flex-1 rounded-2xl bg-white/5 text-center text-3xl font-bold tabular-nums ring-1 ring-white/15 focus:outline-none focus:ring-2 focus:ring-brand-400"
          />
          <button type="button" onClick={() => step(1)} aria-label="زيادة" className="size-16 rounded-2xl bg-white/5 text-3xl ring-1 ring-white/15 active:scale-95 motion-reduce:active:scale-100">
            +
          </button>
        </div>

        {factor > 1 ? (
          <p className="text-center text-sm text-ink-600" aria-live="polite">
            <span className="ltr-value">{qty} × {factor} = {baseQty}</span> حبة في الدفتر
          </p>
        ) : null}

        <button
          type="button"
          disabled={!ready || busy}
          onClick={() => void confirm()}
          className="w-full rounded-2xl bg-brand-400 py-5 text-xl font-bold text-night shadow-glow transition-[transform,opacity] duration-150 active:scale-[0.98] disabled:opacity-30 disabled:shadow-none motion-reduce:active:scale-100"
        >
          {busy ? "جارٍ التسجيل…" : kind === "count" ? "تأكيد العدد" : "تأكيد"}
        </button>

        {recent.length > 0 ? (
          <ul className="space-y-1.5 pb-6">
            {recent.map((r) => (
              <li key={r.key} className="feedback-in flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
                <span className={`size-2 rounded-full ${r.status === "ok" ? "bg-emerald-400" : "bg-amber-400"}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{r.text}</span>
                <span className="text-xs text-ink-400">{r.status === "ok" ? "مسجلة" : "على الجهاز"}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </main>
    </div>,
    document.body,
  );
}
