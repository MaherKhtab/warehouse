// نسخة سطح المكتب: شاشة القفل، وبطاقات الإعدادات (المدة، هواتف المحل، النسخ الاحتياطي).
import Link from "next/link";
import { APP_LOCK_TEXT, isForever, TRIAL_OVER_TEXT } from "@/core/license/app-certificate";
import { licenseDaysLeft } from "@/core/license/guard";
import { Icon } from "@/components/shell/icons";
import { Card } from "@/components/ui/layout";
import { formatDate } from "@/components/wms/common";
import { renderBarcodeSvg } from "@/server/barcode-svg";
import { requestTime } from "@/server/clock";
import { getRuntime } from "@/server/db";
import { desktopState } from "@/server/desktop";
import { lanEnabled, lanUrls } from "@/server/desktop-lan";
import { supportLink } from "@/server/support";
import { ALHADI_NAME, KAIROS_SITE, KAIROS_WHATSAPP } from "@/core/alhadi";
import { ALHADI } from "@/core/edition";
import { btn } from "@/components/ui/styles";
import { ActivateForm, BackupTools, CheckLicense, LanSwitch, SealedBackup } from "./DesktopForms";

/** التطبيق كله على هاتف (mobile/offline): لا هواتف تتصل به، والنسخة تُحفظ خارج الهاتف. */
const onPhone = () => process.env.DESKTOP_PHONE === "1";

export async function DesktopLock() {
  const { verdict, support, message } = await desktopState();
  const reason = verdict.ok ? "expired" : verdict.reason;
  const trialOver = reason === "expired" && verdict.cert?.email === "";
  const copy = trialOver ? TRIAL_OVER_TEXT : APP_LOCK_TEXT[reason];
  const phone = support ?? (ALHADI ? KAIROS_WHATSAPP.international : "");
  const contact = supportLink(trialOver ? `مرحباً، انتهت تجربتي (${verdict.cert?.store ?? ""}) وأريد النسخة.` : `مرحباً، أريد تجديد نسختي (${ALHADI ? ALHADI_NAME : verdict.cert?.email || (verdict.cert?.store ?? "")}).`, phone);
  return (
    <section aria-labelledby="desktop-lock" className="mx-auto flex max-w-lg flex-col items-center gap-5 py-10 text-center sm:py-16">
      <span className="flex size-16 items-center justify-center rounded-3xl bg-amber-100 text-amber-700 ring-1 ring-amber-300/60">
        <Icon name="shield" className="size-8" />
      </span>
      <h1 id="desktop-lock" className="text-2xl font-bold text-ink-900">{copy.title}</h1>
      <p className="leading-relaxed text-ink-600">{(reason === "revoked" && message) || copy.body}</p>
      {trialOver ? <div className="w-full max-w-sm"><ActivateForm /></div> : (
        <>
          <CheckLicense />
          {/* هنا لا في /activate: القفل يغطي كل الصفحات لمن دخل، وتلك منها */}
          <details className="w-full max-w-sm">
            <summary className="cursor-pointer text-sm font-medium text-ink-900 underline">لديّ كلمة مرور جديدة</summary>
            <div className="pt-4"><ActivateForm /></div>
          </details>
        </>
      )}
      <p className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
        {contact ? <a href={contact} target="_blank" rel="noreferrer" className="font-medium text-ink-900 underline">تواصل مع كايروس بواتساب</a> : null}
      </p>
    </section>
  );
}

const Line = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-3"><dt className="text-ink-600">{label}</dt><dd className="ltr-value font-medium text-ink-900">{children}</dd></div>
);

export async function DesktopSettings({ owner }: { owner: boolean }) {
  const { verdict } = await desktopState();
  const cert = verdict.cert;
  if (!cert) return null;
  const forever = isForever(cert.expiresAt);
  const lan = owner && cert.email !== "" ? await lanEnabled((await getRuntime()).admin!) : false;
  const urls = lan ? lanUrls() : [];
  const qr = urls[0] ? renderBarcodeSvg({ ok: true, symbology: "qrcode", data: urls[0] } as Parameters<typeof renderBarcodeSvg>[0]) : null;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      <Card title="نسختك" icon="shield" description={forever ? "نسخة دائمة، تعمل بلا إنترنت." : "تعمل بلا إنترنت حتى موعدها. بعد التجديد اتصل بالإنترنت مرة واحدة ليصل الموعد الجديد."}>
        <dl className="space-y-3 text-sm">
          <Line label="النوع">{cert.plan === "trial" ? "تجربة مجانية" : forever ? "دائمة" : "اشتراك"}</Line>
          {forever ? null : <Line label="تنتهي">{formatDate(new Date(cert.expiresAt))}</Line>}
          {forever ? null : <Line label="الأيام المتبقية">{licenseDaysLeft(cert.expiresAt, requestTime())}</Line>}
          {cert.email ? <Line label="البريد">{cert.email}</Line> : null}
        </dl>
        <CheckLicense />
        {cert.email ? null : <p className="text-sm text-ink-600">وصلك بريد وكلمة مرور؟ <Link href="/activate" className="font-medium text-ink-900 underline">افتح النسخة بهما</Link></p>}
      </Card>
      {owner && !onPhone() ? (
        <Card title="هواتف المحل" icon="scan" description="كل هاتف على واي فاي المحل يدخل بالبريد وكلمة المرور نفسيهما، ويرى بيانات هذا الجهاز نفسها ويعمل عليها مباشرة، بلا إنترنت.">
          {cert.email === "" ? <p className="text-sm text-ink-600">تتاح بعد أن تفتح لك كايروس النسخة ببريد وكلمة مرور.</p> : (
            <>
              {lan && urls.length === 0 ? <p className="text-sm text-ink-600">هذا الجهاز غير متصل بشبكة الآن. صله بواي فاي المحل ثم حدّث الصفحة.</p> : null}
              {urls[0] ? (
                <div className="flex flex-wrap items-center gap-5">
                  {qr ? <div aria-hidden="true" className="w-32 rounded-xl bg-[#fff] p-2 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} /> : null}
                  <div className="min-w-0 space-y-1 text-sm">
                    <p className="text-ink-600">على أندرويد: ثبّت تطبيق كايروس للهاتف فيجد هذا الجهاز وحده. أو امسح الرمز بالكاميرا، أو اكتب العنوان في متصفح الهاتف:</p>
                    {urls.slice(0, 3).map((u) => <p key={u} className="ltr-value text-base font-semibold text-ink-900">{u}</p>)}
                  </div>
                </div>
              ) : null}
              <LanSwitch on={lan} />
              <p className="text-xs leading-relaxed text-ink-500">يبقى هذا الجهاز مفتوحاً والتطبيق يعمل عليه. إن سأل ويندوز عن الجدار الناري فاختر «السماح». افتحه على شبكة تثق بها، وغيّر كلمة المرور عند كايروس إن ضاع هاتف.</p>
            </>
          )}
        </Card>
      ) : null}
      {owner ? (
        <Card title="النسخ الاحتياطي" icon="history" description={onPhone() ? "بياناتك على هذا الهاتف وحده: حذف التطبيق أو ضياع الهاتف يحذفها. احفظ نسخة كل أسبوع خارج الهاتف (Google Drive مثلاً)، فتعود بها على أي هاتف." : "يحفظ التطبيق نسخة كل يوم على هذا الجهاز ويبقي آخر سبع. احفظ أيضاً نسخة على فلاشة: إن تعطل الجهاز تعود بها على غيره."}>
          {ALHADI ? <SealedBackup /> : <BackupTools />}
        </Card>
      ) : null}
      {ALHADI ? (
        <Card title="الدعم" icon="members" description="كايروس صمّمت هذا النظام لمركز الهادي وتتابعه.">
          <div className="flex flex-wrap gap-3">
            <a href={supportLink(`مرحباً، من ${ALHADI_NAME}: `, KAIROS_WHATSAPP.international)!} target="_blank" rel="noreferrer" className={btn("primary")}>واتساب <bdi className="ltr-value">{KAIROS_WHATSAPP.local}</bdi></a>
            <a href={KAIROS_SITE} target="_blank" rel="noreferrer" className={btn("secondary")}>موقع كايروس</a>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
