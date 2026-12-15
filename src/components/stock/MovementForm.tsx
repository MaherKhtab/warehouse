"use client";
// نموذج الحركات المخزنية. الحقول تتكيف مع أعلام المنتج المختار (تسلسلي/تشغيلة/عشري).
// كل حركة تُكتب أولاً في الطابور المحلي بمفتاح idempotency ثابت ثم تُرسل فوراً (نمط Outbox):
// مع الاتصال تُسجَّل خلال لحظات، ودونه تُحفظ على الجهاز وتُرسل تلقائياً عند عودته.
import { TERMS } from "@/core/edition";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CameraScanner } from "@/components/scan/CameraScanner";
import { Segmented } from "@/components/ui/Segmented";
import { VoiceInput } from "@/components/voice/VoiceInput";
import { playCue } from "@/lib/sound";
import { interpretVoice, type VoiceIntent } from "@/lib/voice/interpret";
import { resolveScan } from "@/core/barcode/scan";
import type { StockableVariant } from "@/core/services/catalog";
import { OutboxStorageError } from "@/lib/offline/outbox-store";
import { useOutbox } from "@/lib/offline/outbox-client";
import type { MovementPayload, OutboxMovementKind } from "@/lib/offline/types";
import type { ActionState } from "@/lib/action-state";
import { IDLE } from "@/lib/action-state";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";

export interface LocationOption {
  id: string;
  path: string;
  name: string;
  code: string;
}

/** قيم تملؤها عملية المسح (الموقع، والتشغيلة/الصلاحية/التسلسلي من GS1-128). */
interface Prefill {
  locationId?: string;
  fromLocationId?: string;
  toLocationId?: string;
  lotCode?: string;
  expiresOn?: string;
  serialNumber?: string;
  /** من الإدخال الصوتي أو "استلام سريع" لصنف ناقص. */
  quantity?: string;
}

/** قيم أولية من الرابط (مثل زر "استلام" في تنبيه انخفاض المخزون). */
export interface MovementInitial {
  kind?: OutboxMovementKind;
  variantId?: string;
  locationId?: string;
  quantity?: string;
}

const KINDS: { value: OutboxMovementKind; label: string }[] = [
  { value: "receipt", label: "استلام من مورد" },
  { value: "issue", label: "صرف / بيع" },
  { value: "transfer", label: "نقل بين مواقع" },
  { value: "return_in", label: "مرتجع من عميل" },
  { value: "count", label: "جرد" },
];

const PAYLOAD_FIELDS = [
  "locationId",
  "fromLocationId",
  "toLocationId",
  "quantity",
  "counted",
  "lotCode",
  "serialNumber",
  "expiresOn",
  "unitCost",
  "reference",
  "note",
] as const;

function LocationSelect({
  name,
  label,
  locations,
  defaultValue = "",
}: {
  name: string;
  label: string;
  locations: readonly LocationOption[];
  defaultValue?: string;
}) {
  return (
    <Field label={label}>
      <select name={name} required className={inputClass} defaultValue={defaultValue}>
        <option value="" disabled>
          — اختر —
        </option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.path} — {l.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function readPayload(kind: OutboxMovementKind, variantId: string, fd: FormData): MovementPayload {
  const payload: MovementPayload = { kind, variantId };
  for (const field of PAYLOAD_FIELDS) {
    const v = fd.get(field);
    if (typeof v === "string" && v.trim() !== "") payload[field] = v.trim();
  }
  return payload;
}

export function MovementForm({
  variants,
  locations,
  userId,
  tenantId,
  initial,
}: {
  variants: readonly StockableVariant[];
  locations: readonly LocationOption[];
  userId: string;
  tenantId: string;
  initial?: MovementInitial;
}) {
  const { manager } = useOutbox(userId, tenantId);
  const [kind, setKind] = useState<OutboxMovementKind>(initial?.kind ?? "receipt");
  const [variantId, setVariantId] = useState(
    initial?.variantId && variants.some((v) => v.id === initial.variantId) ? initial.variantId : "",
  );
  const [state, setState] = useState<ActionState>(IDLE);
  const [pending, setPending] = useState(false);
  const [resetAt, setResetAt] = useState(0);
  const [prefill, setPrefill] = useState<Prefill>(() => ({
    locationId: initial?.locationId && locations.some((l) => l.id === initial.locationId) ? initial.locationId : undefined,
    quantity: initial?.quantity,
  }));
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string; tick: number } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  /** مسار مسح واحد لكل المصادر (قارئ USB، الكاميرا): يُحوَّل محلياً (دون اتصال) إلى صنف أو موقع. */
  function applyScan(raw: string) {
    const result = resolveScan(raw, {
      variants: variants.map((v) => ({ id: v.id, sku: v.sku, barcode: v.barcode, label: v.label })),
      locations: locations.map((l) => ({ id: l.id, code: l.code, path: l.path })),
    });
    playCue(result.type === "unknown" ? "error" : "scan");
    if (result.type === "variant") {
      setVariantId(result.variant.id);
      setPrefill((p) => ({
        ...p,
        lotCode: result.lotCode ?? p.lotCode,
        expiresOn: result.expiresOn ?? p.expiresOn,
        serialNumber: result.serialNumber ?? p.serialNumber,
      }));
      setScanMsg({ ok: true, text: `الصنف: ${result.variant.sku} — ${result.variant.label}`, tick: Date.now() });
    } else if (result.type === "location") {
      const id = result.location.id;
      setPrefill((p) =>
        kind === "transfer"
          ? p.fromLocationId && !p.toLocationId
            ? { ...p, toLocationId: id }
            : { ...p, fromLocationId: id, toLocationId: undefined }
          : { ...p, locationId: id },
      );
      setScanMsg({ ok: true, text: `الموقع: ${result.location.path}`, tick: Date.now() });
    } else {
      setScanMsg({ ok: false, text: `رمز غير معروف في هذا ${TERMS.thePlace}: ${result.code}`, tick: Date.now() });
    }
  }

  /** ماسح USB يكتب الرمز ثم Enter. */
  function onScan(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault(); // لا يُرسل النموذج من حقل المسح
    const value = e.currentTarget.value;
    e.currentTarget.value = "";
    applyScan(value);
  }

  const voiceData = {
    variants: variants.map((v) => ({ id: v.id, sku: v.sku, label: v.fullName })),
    locations: locations.map((l) => ({ id: l.id, code: l.code, path: l.path, name: l.name })),
  };

  /** ملخص ما فهمناه من الجملة، يظهر للمستخدم قبل التأكيد. */
  function describeVoice(transcript: string) {
    const intent = interpretVoice(transcript, voiceData);
    const parts = [
      intent.kind && `النوع: ${KINDS.find((k) => k.value === intent.kind)?.label}`,
      intent.variant && `الصنف: ${intent.variant.sku} — ${intent.variant.label}`,
      intent.quantity !== undefined && `الكمية: ${intent.quantity}`,
      intent.locationId && `الموقع: ${pathOf(intent.locationId)}`,
      intent.fromLocationId && `من: ${pathOf(intent.fromLocationId)} ← إلى: ${pathOf(intent.toLocationId)}`,
    ].filter(Boolean) as string[];
    if (parts.length === 0) return null;
    return (
      <ul className="space-y-0.5">
        {parts.map((p) => (
          <li key={p}>• {p}</li>
        ))}
      </ul>
    );
  }

  function applyVoice(transcript: string) {
    const intent: VoiceIntent = interpretVoice(transcript, voiceData);
    const nextKind = intent.kind ?? kind;
    if (intent.kind) setKind(intent.kind);
    if (intent.variant) setVariantId(intent.variant.id);
    const quantity = intent.quantity === undefined ? undefined : String(intent.quantity);
    setPrefill((p) => ({
      ...(nextKind === kind ? p : {}),
      ...(nextKind === "transfer"
        ? { fromLocationId: intent.fromLocationId ?? intent.locationId ?? p.fromLocationId, toLocationId: intent.toLocationId ?? p.toLocationId }
        : { locationId: intent.locationId ?? intent.toLocationId ?? p.locationId }),
      quantity: quantity ?? p.quantity,
    }));
    setState(IDLE);
    setScanMsg({ ok: true, text: "طُبّق الإدخال الصوتي — راجع الحقول ثم سجّل", tick: Date.now() });
  }

  const variant = variants.find((v) => v.id === variantId);
  const pathOf = (id?: string) => locations.find((l) => l.id === id)?.path ?? "؟";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || !variant) return;
    const payload = readPayload(kind, variant.id, new FormData(e.currentTarget));
    const route =
      kind === "transfer"
        ? `${pathOf(payload.fromLocationId)} ← ${pathOf(payload.toLocationId)}`
        : pathOf(payload.locationId);
    const summary = {
      kindLabel: KINDS.find((k) => k.value === kind)?.label ?? kind,
      item: variant.sku,
      route,
      quantity: kind === "count" ? `معدود: ${payload.counted ?? ""}` : (payload.quantity ?? ""),
    };

    setPending(true);
    setState(IDLE);
    try {
      const { entry, direct } = await manager.enqueue(payload, summary);
      const result = entry?.status ?? (direct?.status === "synced" ? "synced" : "failed");
      const at = Date.now();
      if (result === "synced") {
        playCue("success");
        setState({ status: "ok", message: entry?.duplicate || (direct?.status === "synced" && direct.duplicate) ? "الحركة مسجلة مسبقاً (لم تتكرر)" : "تم تسجيل الحركة", at });
        setResetAt(at);
        setPrefill({});
        scanRef.current?.focus();
      } else if (result === "pending" || result === "syncing") {
        // محفوظة على الجهاز: النموذج يُفرّغ لإدخال الحركة التالية.
        playCue("queued");
        setState({ status: "ok", message: "حُفظت الحركة على هذا الجهاز وستُرسل تلقائياً عند توفر الاتصال", at });
        setResetAt(at);
        setPrefill({});
        scanRef.current?.focus();
      } else {
        // رفض فوري والمستخدم أمامه: تبقى القيم ليصححها، ويُخفى السجل الفاشل من القائمة (يبقى محفوظاً).
        const message = entry?.lastError?.message ?? (direct?.status === "rejected" ? direct.error.message : "تعذر تسجيل الحركة");
        if (entry) await manager.dismiss(entry.idempotencyKey);
        playCue("error");
        setState({ status: "error", message, at });
      }
    } catch (error) {
      const message =
        error instanceof OutboxStorageError ? error.message : "تعذر حفظ الحركة على هذا الجهاز. حاول مرة أخرى.";
      playCue("error");
      setState({ status: "error", message, at: Date.now() });
    } finally {
      setPending(false);
    }
  }

  if (variants.length === 0 || locations.length === 0) {
    return (
      <p className="text-sm text-ink-500">
        تحتاج إلى نسخة منتج واحدة على الأقل في الكتالوج وموقع فيزيائي واحد على الأقل قبل تسجيل الحركات.
      </p>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <Segmented
        label="نوع الحركة"
        options={KINDS}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setState(IDLE); // رسالة النتيجة السابقة لا تخص النوع الجديد
          setPrefill({});
        }}
      />

      <div className="space-y-1">
        <label htmlFor="scan-input" className="mb-1 block text-sm font-medium text-ink-700">
          مسح سريع
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative min-w-0 flex-1">
          <input
            id="scan-input"
            ref={scanRef}
            onKeyDown={onScan}
            autoComplete="off"
            placeholder="امسح باركود الصنف أو رمز الموقع ثم Enter"
            aria-describedby="scan-feedback"
            className={`${inputClass} border-dashed`}
          />
          {/* ومضة النتيجة: key جديد لكل مسح يعيد تشغيل الحركة؛ الحقل يبقى جاهزاً للمسح التالي */}
          {scanMsg ? (
            <span
              key={scanMsg.tick}
              aria-hidden="true"
              className={`scan-flash pointer-events-none absolute inset-0 rounded-xl ${scanMsg.ok ? "ok" : "bad"}`}
            />
          ) : null}
          </span>
          <CameraScanner onCode={applyScan} />
        </div>
        <p
          id="scan-feedback"
          role="status"
          aria-live="polite"
          className={`min-h-4 text-xs ${scanMsg?.ok === false ? "text-rose-700" : "text-emerald-700"}`}
        >
          {scanMsg ? (
            <span key={scanMsg.tick} className={`inline-block ${scanMsg.ok ? "feedback-in" : "shake"}`}>
              {scanMsg.text}
            </span>
          ) : null}
        </p>
      </div>

      <VoiceInput
        label="إدخال الحركة بالصوت"
        hint="مثال: «استلام عشرين كرتون شحن في منطقة الاستلام»"
        describe={describeVoice}
        onConfirm={applyVoice}
      />

      <Field label="الصنف">
        <select
          name="variantId"
          required
          className={inputClass}
          value={variantId}
          onChange={(e) => setVariantId(e.target.value)}
        >
          <option value="" disabled>
            — اختر —
          </option>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.sku} — {v.label}
            </option>
          ))}
        </select>
      </Field>

      {/* إعادة ضبط الحقول عند تغيير النوع أو بعد حفظ ناجح أو مسح جديد.
          لا يُعاد ضبط الموقع عند تغيير الصنف: فقط حقل الكمية يتبع الصنف (يُقفل على 1 للتسلسلي) */}
      <div key={`${kind}-${resetAt}-${JSON.stringify(prefill)}`} className="space-y-3">
        {kind === "transfer" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <LocationSelect name="fromLocationId" label="من موقع" locations={locations} defaultValue={prefill.fromLocationId} />
            <LocationSelect name="toLocationId" label="إلى موقع" locations={locations} defaultValue={prefill.toLocationId} />
          </div>
        ) : (
          <LocationSelect
            name="locationId"
            label={kind === "issue" ? "من موقع" : "الموقع"}
            locations={locations}
            defaultValue={prefill.locationId}
          />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {kind === "count" ? (
            <Field label="الكمية المعدودة فعلياً" hint="يُسجَّل الفرق فقط كحركة جرد">
              <input name="counted" required inputMode="decimal" defaultValue={prefill.quantity} className={`${inputClass} ltr-value`} />
            </Field>
          ) : (
            <Field label="الكمية" hint={variant?.allowFractional ? "تقبل حتى 4 خانات عشرية" : "عدد صحيح"}>
              <input
                key={variantId}
                name="quantity"
                required
                inputMode={variant?.allowFractional ? "decimal" : "numeric"}
                defaultValue={variant?.trackSerial ? "1" : (prefill.quantity ?? "")}
                readOnly={variant?.trackSerial}
                className={`${inputClass} ltr-value`}
              />
            </Field>
          )}
          {variant?.trackSerial && (
            <Field label="الرقم التسلسلي">
              <input name="serialNumber" required defaultValue={prefill.serialNumber} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          {variant?.trackLot && (
            <Field label="رمز التشغيلة">
              <input name="lotCode" required defaultValue={prefill.lotCode} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          {variant?.trackLot && (kind === "receipt" || kind === "return_in") && (
            <Field label="تاريخ الصلاحية">
              <input name="expiresOn" type="date" defaultValue={prefill.expiresOn} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          {kind === "receipt" && (
            <Field label="تكلفة الوحدة">
              <input name="unitCost" inputMode="decimal" className={`${inputClass} ltr-value`} />
            </Field>
          )}
          <Field label="المرجع" hint="رقم فاتورة أو أمر">
            <input name="reference" className={inputClass} />
          </Field>
        </div>
        {kind !== "count" && (
          <Field label="ملاحظة">
            <input name="note" className={inputClass} />
          </Field>
        )}
      </div>

      {!pending ? <FormStatus state={state} /> : null}
      <SubmitButton pending={pending} pendingLabel="جارٍ التسجيل...">
        تسجيل
      </SubmitButton>
    </form>
  );
}
