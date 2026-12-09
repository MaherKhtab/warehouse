import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listOutboundShipments } from "@/core/services/outbound";
import { getFeatures, requireStore } from "@/server/auth/session";
import { renderBarcodeSvg } from "@/server/barcode-svg";
import { PrintButton } from "@/components/labels/PrintButton";
import { Loading } from "@/components/ui/layout";
import { btn } from "@/components/ui/styles";
import { FeatureLocked } from "@/components/wms/common";

export const metadata: Metadata = { title: "ملصق الشحنة" };

type Params = Promise<{ id: string }>;

/** ملصق 100×150 مم لكل كرتونة: بيانات المستلم، رقم التتبع (Code 128)، وSSCC بصيغة GS1-128 (00). */
async function LabelContent({ params }: { params: Params }) {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("shipping")) return <FeatureLocked feature="shipping" />;
  const { id } = await params;
  const s = (await listOutboundShipments(ctx.db, ctx.tenant.id)).find((x) => x.id === id);
  if (!s) notFound();
  const tracking = s.trackingNumber ? renderBarcodeSvg({ ok: true, symbology: "code128", data: s.trackingNumber, humanText: s.trackingNumber }) : null;
  return (
    <div className="space-y-6">
      <style>{"@page { size: 100mm 150mm; margin: 0 }"}</style>
      <div className="no-print flex flex-wrap items-center gap-3">
        <Link href="/shipping" className={btn("secondary", "sm")}>
          رجوع
        </Link>
        <PrintButton count={s.packages.length} />
      </div>
      <div className="flex flex-wrap gap-6">
        {s.packages.map((p, i) => {
          const sscc = renderBarcodeSvg({ ok: true, symbology: "gs1-128", data: `(00)${p.sscc}`, humanText: `(00) ${p.sscc}` });
          return (
            <article key={p.sscc} className="ship-label pop-in" style={{ animationDelay: `${i * 80}ms` }}>
              <header className="flex items-start justify-between gap-2 border-b-2 border-black pb-2">
                <div>
                  <p className="text-[9pt]">من: {ctx.tenant.name}</p>
                  <p className="text-[16pt] font-bold leading-tight">{s.carrier}</p>
                </div>
                <p className="text-end text-[9pt]">
                  كرتونة {i + 1}/{s.packages.length}
                  <br />
                  {p.weightKg ? `${p.weightKg} كغ` : ""}
                </p>
              </header>
              <section className="border-b-2 border-black py-2">
                <p className="text-[9pt]">إلى</p>
                <p className="text-[14pt] font-bold leading-tight">{s.shipTo.name}</p>
                <p className="text-[10pt]">{[s.shipTo.city, s.shipTo.address].filter(Boolean).join(" · ")}</p>
                {s.shipTo.phone ? <p className="ltr-value text-[10pt]">{s.shipTo.phone}</p> : null}
                <p className="mt-1 text-[9pt]">
                  الطلب <span className="ltr-value">{s.orderRef}</span> · <span className="ltr-value">{s.reference}</span>
                </p>
              </section>
              <section className="space-y-1 border-b-2 border-black py-2 text-center">
                <p className="text-[8pt]">رقم التتبع</p>
                {tracking ? <div className="ship-barcode" dangerouslySetInnerHTML={{ __html: tracking }} /> : null}
                <p className="ltr-value font-mono text-[11pt] font-bold">{s.trackingNumber}</p>
              </section>
              <section className="space-y-1 pt-2 text-center">
                <p className="text-[8pt]">SSCC</p>
                {sscc ? <div className="ship-barcode" dangerouslySetInnerHTML={{ __html: sscc }} /> : null}
                <p className="ltr-value font-mono text-[10pt]">(00) {p.sscc}</p>
              </section>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export default function ShipmentLabelPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Loading variant="lines" />}>
      <LabelContent params={params} />
    </Suspense>
  );
}
