import type { Metadata } from "next";
import { Suspense } from "react";
import { hasRole } from "@/core/services/memberships";
import { listApiKeys, listWebhooks, WEBHOOK_EVENTS } from "@/core/services/integrations";
import {
  createApiKeyAction,
  createWebhookAction,
  dispatchWebhooksAction,
  importAsnAction,
  revokeApiKeyAction,
  toggleWebhookAction,
} from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Stat, StatStrip } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "API والتكامل" };

const EVENT_LABELS: Record<(typeof WEBHOOK_EVENTS)[number], string> = {
  "stock.moved": "كل حركة مخزون",
  "order.picked": "اكتمال تجهيز طلب",
  "shipment.dispatched": "مغادرة شحنة",
  "receiving.closed": "إغلاق أمر استلام",
};

const ENDPOINTS: readonly { method: "GET" | "POST"; path: string; what: string; body?: string }[] = [
  { method: "GET", path: "/api/v1/stock?sku=TAPE-48", what: "الرصيد والمحجور والمحجوز والمتاح للبيع (ATP)" },
  { method: "POST", path: "/api/v1/movements", what: "حركة receipt | issue | transfer — ترويسة Idempotency-Key إلزامية", body: '{"type":"receipt","sku":"TAPE-48","location":"A1","quantity":10}' },
  { method: "POST", path: "/api/v1/orders", what: "طلب بيع: حجز ATP ذري وقائمة تجهيز اختيارية", body: '{"orderRef":"SO-9001","lines":[{"sku":"TAPE-48","quantity":2}],"pick":"fefo"}' },
  { method: "POST", path: "/api/v1/asn", what: "إشعار شحن مسبق JSON أو CSV أو EDI X12 856 → أمر استلام" },
  { method: "GET", path: "/api/v1/shipments?orderRef=SO-9001", what: "حالة الشحن ورقم التتبع وأرقام SSCC" },
  { method: "POST", path: "/api/v1/webhooks/dispatch", what: "إرسال الإشعارات المعلّقة (لجدولة دورية)" },
];

const SAMPLE_X12 = "ST*856*0001~BSN*00*ASN-1001*20260105~DTM*017*20260108~N1*SF*مصنع الخليج~LIN**SK*TAPE-48~SN1**10*EA~SE*7*0001~";

async function IntegrationsContent() {
  const ctx = await requireStore("manager");
  if (!(await getFeatures()).has("api")) return <FeatureLocked feature="api" />;
  const owner = hasRole(ctx.role, "owner");
  const [keys, hooks] = await Promise.all([listApiKeys(ctx.db, ctx.tenant.id), listWebhooks(ctx.db, ctx.tenant.id)]);
  const pending = hooks.reduce((n, h) => n + h.pending, 0);

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص التكامل">
        <Stat icon="plug" tone="brand" label="مفاتيح فعّالة" value={keys.filter((k) => !k.revokedAt).length} />
        <Stat icon="arrow" label="عناوين Webhook" value={hooks.length} />
        <Stat icon="history" tone={pending ? "amber" : "emerald"} label="إشعارات معلّقة" value={pending} />
        <Stat icon="shield" tone="emerald" label="أُرسلت بنجاح" value={hooks.reduce((n, h) => n + h.delivered, 0)} />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="مفاتيح API" icon="plug" description="يُحفظ تجزيء المفتاح فقط (SHA-256)؛ المفتاح يحدد المتجر، وكل حركة عبره تُنسب إليه في سجل التدقيق">
          {keys.length === 0 ? (
            <EmptyState icon="plug">لا مفاتيح بعد.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {keys.map((k) => (
                <li key={k.id} className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 ring-1 ${k.revokedAt ? "bg-ink-50 opacity-60 ring-ink-900/5" : "bg-white ring-ink-900/10"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{k.name}</span>
                    <span className="ltr-value font-mono text-xs text-ink-500">wh_{k.prefix}_••••</span>
                  </span>
                  <Badge tone={k.canWrite ? "amber" : "sky"}>{k.canWrite ? "قراءة وكتابة" : "قراءة"}</Badge>
                  <span className="text-xs text-ink-500">{k.lastUsedAt ? `آخر استخدام ${formatDate(k.lastUsedAt)}` : "لم يُستخدم"}</span>
                  {k.revokedAt ? <Badge tone="rose">ملغى</Badge> : owner ? <ActionButton action={revokeApiKeyAction} fields={{ id: k.id }} label="إلغاء" variant="danger" size="xs" confirm="إلغاء المفتاح فوراً؟ أي تكامل يستخدمه سيتوقف." /> : null}
                </li>
              ))}
            </ul>
          )}
          {owner ? (
            <ActionForm action={createApiKeyAction} submitLabel="أنشئ مفتاحاً" className="space-y-3 border-t border-ink-900/5 pt-4">
              <Field label="اسم التكامل">
                <input name="name" required placeholder="المتجر الإلكتروني" className={inputClass} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="canWrite" className="accent-brand-500" /> يسمح بالكتابة (حركات، طلبات، ASN)
              </label>
            </ActionForm>
          ) : (
            <Notice tone="info">إنشاء المفاتيح وإلغاؤها للمالك.</Notice>
          )}
        </Card>

        <Card
          title="Webhooks"
          icon="arrow"
          description="الحدث يُكتب مع التغيير في المعاملة نفسها (لا أحداث مفقودة)، ويُرسل موقّعاً HMAC-SHA256 مع إعادة المحاولة حتى 5 مرات"
          action={pending ? <ActionButton action={dispatchWebhooksAction} fields={{}} label={`أرسل ${pending} الآن`} variant="primary" size="xs" /> : null}
        >
          {hooks.length === 0 ? (
            <EmptyState icon="arrow">لا عناوين بعد.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {hooks.map((h) => (
                <li key={h.id} className="space-y-1.5 rounded-xl bg-white px-3 py-2 ring-1 ring-ink-900/10">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="ltr-value min-w-0 flex-1 truncate font-mono text-xs">{h.url}</span>
                    {owner ? <ActionButton action={toggleWebhookAction} fields={{ id: h.id, active: String(!h.isActive) }} label={h.isActive ? "إيقاف" : "تفعيل"} variant="ghost" size="xs" /> : null}
                  </p>
                  <p className="flex flex-wrap gap-1.5">
                    {h.events.map((e) => (
                      <Badge key={e}>{EVENT_LABELS[e as keyof typeof EVENT_LABELS] ?? e}</Badge>
                    ))}
                  </p>
                  <p className="text-xs text-ink-500">
                    أُرسل <span className="ltr-value">{h.delivered}</span> · معلّق <span className="ltr-value">{h.pending}</span> · فشل <span className="ltr-value">{h.failed}</span>
                    {h.lastError ? <span className="text-rose-700"> · آخر خطأ: {h.lastError}</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {owner ? (
            <ActionForm action={createWebhookAction} submitLabel="أضف العنوان" className="space-y-3 border-t border-ink-900/5 pt-4">
              <Field label="عنوان الاستقبال">
                <input name="url" type="url" required placeholder="https://erp.example.com/hooks/warehouse" className={`${inputClass} ltr-value`} />
              </Field>
              <fieldset className="grid gap-1.5 sm:grid-cols-2">
                <legend className="mb-1 text-sm font-medium text-ink-700">الأحداث</legend>
                {WEBHOOK_EVENTS.map((e) => (
                  <label key={e} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="events" value={e} defaultChecked={e !== "stock.moved"} className="accent-brand-500" /> {EVENT_LABELS[e]}
                  </label>
                ))}
              </fieldset>
            </ActionForm>
          ) : null}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <Card title="واجهة API ‏v1" icon="report" description="Authorization: Bearer wh_… · JSON · الأخطاء بصيغة {error: {code, message}} برسائل عربية">
          <ul className="space-y-2">
            {ENDPOINTS.map((e) => (
              <li key={e.path} className="space-y-1 rounded-xl bg-ink-50/70 px-3 py-2 ring-1 ring-ink-900/5">
                <p className="flex flex-wrap items-center gap-2">
                  <Badge tone={e.method === "GET" ? "sky" : "amber"}>{e.method}</Badge>
                  <code className="ltr-value font-mono text-xs">{e.path}</code>
                </p>
                <p className="text-xs text-ink-600">{e.what}</p>
                {e.body ? <pre className="overflow-x-auto rounded-lg bg-ink-950 p-2 text-start font-mono text-[11px] text-brand-200" dir="ltr">{e.body}</pre> : null}
              </li>
            ))}
          </ul>
          <pre className="overflow-x-auto rounded-xl bg-ink-950 p-3 text-start font-mono text-[11px] leading-relaxed text-ink-200" dir="ltr">
            {`curl -X POST https://<your-host>/api/v1/movements \\
  -H "Authorization: Bearer wh_xxxxxxxxxx_…" \\
  -H "Idempotency-Key: order-778-line-1" \\
  -H "Content-Type: application/json" \\
  -d '{"type":"issue","sku":"TAPE-48","location":"A1","quantity":2,"reference":"SO-778"}'

# التحقق من توقيع Webhook:
# expected = "sha256=" + HMAC_SHA256(secret, X-Warehouse-Timestamp + "." + rawBody)`}
          </pre>
        </Card>

        <Card title="استيراد ASN" icon="box" description="الصق JSON أو CSV (sku,quantity) أو EDI X12 856 — الرموز تُطابق بالـ SKU أو الباركود أو باركود الكرتون (× المعامل)" className="lg:sticky lg:top-20 lg:self-start">
          <ActionForm action={importAsnAction} submitLabel="حوّل إلى أمر استلام">
            <Field label="المستند">
              <textarea name="document" required rows={6} defaultValue={SAMPLE_X12} className={`${inputClass} ltr-value font-mono text-xs`} />
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="الرقم (لـ CSV)">
                <input name="reference" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="المورد (لـ CSV)">
                <input name="supplier" className={inputClass} />
              </Field>
            </div>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="plug" title="API والتكامل" description="اربط المتجر الإلكتروني وERP والموردين: مفاتيح API، إشعارات موقّعة، وإشعارات شحن مسبقة بصيغة EDI." />
      <Suspense fallback={<Loading variant="split" />}>
        <IntegrationsContent />
      </Suspense>
    </div>
  );
}
