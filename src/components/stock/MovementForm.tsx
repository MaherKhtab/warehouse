"use client";
// نموذج الحركات المخزنية. الحقول تتكيف مع أعلام المنتج المختار (تسلسلي/تشغيلة/عشري).
// كل خانة تملؤها اليد أو القارئ أو الصوت، وما كُتب لا يضيع حين يملأ غيرُه خانة أخرى. وبعد الحفظ يبقى الموقع والمرجع للحركة التالية.
// كل حركة تُكتب أولاً في الطابور المحلي بمفتاح idempotency ثابت ثم تُرسل فوراً (نمط Outbox):
// مع الاتصال تُسجَّل خلال لحظات، ودونه تُحفظ على الجهاز وتُرسل تلقائياً عند عودته.
import { TERMS } from "@/core/edition";
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CameraScanner } from "@/components/scan/CameraScanner";
import { Picker } from "@/components/ui/Picker";
import { Segmented } from "@/components/ui/Segmented";
import { VoiceInput } from "@/components/voice/VoiceInput";
import { playCue } from "@/lib/sound";
import { interpretVoice, type VoiceIntent } from "@/lib/voice/interpret";
import { resolveScan } from "@/core/barcode/scan";
import type { StockableVariant } from "@/core/services/catalog";
import { readField } from "@/lib/numbers";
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

/** قيم الخانات كلها في مكان واحد. */
type Fields = Record<(typeof PAYLOAD_FIELDS)[number], string>;
const EMPTY: Fields = { locationId: "", fromLocationId: "", toLocationId: "", quantity: "", counted: "", lotCode: "", serialNumber: "", expiresOn: "", unitCost: "", reference: "", note: "" };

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

/** ما يُرسل: الخانات الظاهرة لهذا النوع من الحركة فقط. */
function readPayload(kind: OutboxMovementKind, variant: StockableVariant, fields: Fields): MovementPayload {
  const payload: MovementPayload = { kind, variantId: variant.id };
  const shown = new Set<string>([
    ...(kind === "transfer" ? ["fromLocationId", "toLocationId"] : ["locationId"]),
    kind === "count" ? "counted" : "quantity",
    ...(variant.trackSerial ? ["serialNumber"] : []),
    ...(variant.trackLot ? ["lotCode", ...(kind === "receipt" || kind === "return_in" ? ["expiresOn"] : [])] : []),
    ...(kind === "receipt" ? ["unitCost"] : []),
    ...(kind === "count" ? [] : ["note"]),
    "reference",
  ]);
  for (const field of PAYLOAD_FIELDS) if (shown.has(field) && fields[field].trim() !== "") payload[field] = readField(field, fields[field]);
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
  const [fields, setFields] = useState<Fields>(() => ({
    ...EMPTY,
    locationId: initial?.locationId && locations.some((l) => l.id === initial.locationId) ? initial.locationId : "",
    quantity: initial?.quantity ?? "",
  }));
  const put = (p: Partial<Fields>) => setFields((f) => ({ ...f, ...p }));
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
      setFields((f) => ({
        ...f,
        lotCode: result.lotCode ?? f.lotCode,
        expiresOn: result.expiresOn ?? f.expiresOn,
        serialNumber: result.serialNumber ?? f.serialNumber,
      }));
      setScanMsg({ ok: true, text: `الصنف: ${result.variant.label}`, tick: Date.now() });
    } else if (result.type === "location") {
      const id = result.location.id;
      setFields((f) =>
        kind === "transfer" ? (f.fromLocationId && !f.toLocationId ? { ...f, toLocationId: id } : { ...f, fromLocationId: id, toLocationId: "" }) : { ...f, locationId: id },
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

  const voiceData = useMemo(
    () => ({
      variants: variants.map((v) => ({ id: v.id, sku: v.sku, label: v.fullName })),
      locations: locations.map((l) => ({ id: l.id, code: l.code, path: l.path, name: l.name })),
    }),
    [locations, variants],
  );
  const items = useMemo(() => variants.map((v) => ({ value: v.id, label: v.fullName, hint: v.sku, codes: [v.sku, v.barcode] })), [variants]);
  const places = useMemo(() => locations.map((l) => ({ value: l.id, label: l.name, hint: l.path, codes: [l.code, l.path] })), [locations]);

  /** ملخص ما فهمناه من الجملة، يظهر للمستخدم قبل التأكيد. */
  function describeVoice(transcript: string) {
    const intent = interpretVoice(transcript, voiceData);
    const parts = [
      intent.kind && `النوع: ${KINDS.find((k) => k.value === intent.kind)?.label}`,
      intent.variant && `الصنف: ${intent.variant.label}`,
      intent.quantity !== undefined && `الكمية: ${intent.quantity}`,
      intent.locationId && `الموقع: ${nameOf(intent.locationId)}`,
      intent.fromLocationId && `من: ${nameOf(intent.fromLocationId)} ← إلى: ${nameOf(intent.toLocationId)}`,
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
    setFields((f) => ({
      ...f,
      ...(nextKind === "transfer"
        ? { fromLocationId: intent.fromLocationId ?? intent.locationId ?? f.fromLocationId, toLocationId: intent.toLocationId ?? f.toLocationId }
        : { locationId: intent.locationId ?? intent.toLocationId ?? f.locationId }),
      ...(quantity === undefined ? {} : nextKind === "count" ? { counted: quantity } : { quantity }),
    }));
    setState(IDLE);
    setScanMsg({ ok: true, text: "عُبّئت الخانات من كلامك. راجعها ثم سجّل.", tick: Date.now() });
  }

  const variant = variants.find((v) => v.id === variantId);
  const pathOf = (id?: string) => locations.find((l) => l.id === id)?.path ?? "؟";
  const nameOf = (id?: string) => locations.find((l) => l.id === id)?.name ?? "؟";
  /** بعد حفظ ناجح: يُفرَّغ ما يخص الصنف، ويبقى المكان والمرجع لما بعده. */
  const next = () => {
    setVariantId("");
    setFields((f) => ({ ...EMPTY, locationId: f.locationId, fromLocationId: f.fromLocationId, toLocationId: f.toLocationId, reference: f.reference }));
    if (!window.matchMedia("(pointer: coarse)").matches) scanRef.current?.focus();
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || !variant) return;
    const payload = readPayload(kind, variant, { ...fields, quantity: variant.trackSerial ? "1" : fields.quantity });
    const route =
      kind === "transfer"
        ? `${pathOf(payload.fromLocationId)} ← ${pathOf(payload.toLocationId)}`
        : pathOf(payload.locationId);
    const summary = {
      kindLabel: KINDS.find((k) => k.value === kind)?.label ?? kind,
      item: variant.fullName,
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
        next();
      } else if (result === "pending" || result === "syncing") {
        // محفوظة على الجهاز: النموذج يُفرّغ لإدخال الحركة التالية.
        playCue("queued");
        setState({ status: "ok", message: "حُفظت الحركة على هذا الجهاز وستُرسل تلقائياً عند توفر الاتصال", at });
        next();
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
        <Picker options={items} native={0} required value={variantId} onChange={setVariantId} label="الصنف" placeholder="اكتب الصنف أو قله أو امسحه" />
      </Field>

      <div className="space-y-3">
        {kind === "transfer" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="من موقع">
              <Picker options={places} native={12} required value={fields.fromLocationId} onChange={(v) => put({ fromLocationId: v })} label="من موقع" placeholder="اختر الموقع" />
            </Field>
            <Field label="إلى موقع">
              <Picker options={places} native={12} required value={fields.toLocationId} onChange={(v) => put({ toLocationId: v })} label="إلى موقع" placeholder="اختر الموقع" />
            </Field>
          </div>
        ) : (
          <Field label={kind === "issue" ? "من موقع" : "الموقع"}>
            <Picker options={places} native={12} required value={fields.locationId} onChange={(v) => put({ locationId: v })} label={kind === "issue" ? "من موقع" : "الموقع"} placeholder="اختر الموقع" />
          </Field>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {kind === "count" ? (
            <Field label="الكمية المعدودة فعلياً" hint="يُسجَّل الفرق فقط كحركة جرد">
              <input required inputMode="decimal" autoComplete="off" value={fields.counted} onChange={(e) => put({ counted: e.target.value })} className={`${inputClass} ltr-value`} />
            </Field>
          ) : (
            <Field label="الكمية" hint={variant?.trackSerial ? "لكل رقم تسلسلي قطعة واحدة" : variant?.allowFractional ? "تقبل الكسور" : undefined}>
              <input
                required
                inputMode={variant?.allowFractional ? "decimal" : "numeric"}
                autoComplete="off"
                value={variant?.trackSerial ? "1" : fields.quantity}
                readOnly={variant?.trackSerial}
                onChange={(e) => put({ quantity: e.target.value })}
                className={`${inputClass} ltr-value`}
              />
            </Field>
          )}
          {variant?.trackSerial && (
            <Field label="الرقم التسلسلي">
              <input required autoComplete="off" value={fields.serialNumber} onChange={(e) => put({ serialNumber: e.target.value })} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          {variant?.trackLot && (
            <Field label="رمز التشغيلة">
              <input required autoComplete="off" value={fields.lotCode} onChange={(e) => put({ lotCode: e.target.value })} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          {variant?.trackLot && (kind === "receipt" || kind === "return_in") && (
            <Field label="تاريخ الصلاحية">
              <input type="date" value={fields.expiresOn} onChange={(e) => put({ expiresOn: e.target.value })} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          {kind === "receipt" && (
            <Field label="تكلفة الوحدة" hint="اختياري">
              <input inputMode="decimal" autoComplete="off" value={fields.unitCost} onChange={(e) => put({ unitCost: e.target.value })} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          <Field label="المرجع" hint="رقم فاتورة أو أمر">
            <input autoComplete="off" value={fields.reference} onChange={(e) => put({ reference: e.target.value })} className={inputClass} />
          </Field>
        </div>
        {kind !== "count" && (
          <Field label="ملاحظة">
            <input autoComplete="off" value={fields.note} onChange={(e) => put({ note: e.target.value })} className={inputClass} />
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
