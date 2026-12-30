"use server";
// قسم «التطبيقات» في غرفة التحكم: إنشاء دخول لزبون (تطبيق أو موقع)، وإدارة نسخ التطبيقات. لمالك المنصة وحده.
import { revalidatePath } from "next/cache";
import { DomainError } from "@/core/db/errors";
import { whatsappNumber } from "@/core/phone";
import { isEditionId } from "@/core/editions";
import { isAppId } from "@/core/license/app-certificate";
import { createSiteAccount } from "@/core/services/accounts";
import { APP_LICENSE_OPS, approveTrial, createAppLicense, renewAppLicense, resetAppPassword, runAppLicenseOp, setAppFeature, setAppNotice, type AppLicense, type AppLicenseOp, type Term } from "@/core/services/app-licenses";
import { applyTemplateNamed } from "@/core/services/console";
import { suggestPassword } from "@/core/suggest-password";
import { galleryFor } from "@/core/template-gallery";
import { getConsole } from "../console-page";
import { toErrorState } from "../action-utils";

export interface Handover {
  /** ما يُسلَّم للزبون: يظهر مرة واحدة ولا يُحفظ نصاً في أي مكان. */
  email: string;
  password: string | null;
  target: string;
  name: string;
  whatsapp: string | null;
  note: string;
  /** قالب المهنة المطبّق على حسابه. */
  template?: string;
}
export type AppsResult = { ok: true; handover?: Handover } | { ok: false; message: string };

const failed = (error: unknown): AppsResult => {
  const state = toErrorState(error);
  return { ok: false, message: state.status === "error" ? state.message : "تعذر إتمام العملية" };
};

async function console_() {
  const access = await getConsole();
  if (!access.ok) throw new DomainError("VALIDATION", access.reason);
  return access;
}

export interface NewAccessInput { target: string; name: string; storeName: string; email: string; password: string; whatsapp: string; employee: boolean; days: Term; /** قالب مهنة لحساب موقع، أو فارغ. */ trade: string }

/** target = «app:warehouse» أو «site:homeware». */
export async function createAccessAction(input: NewAccessInput): Promise<AppsResult> {
  try {
    const access = await console_();
    const whatsapp = whatsappNumber(input.whatsapp);
    if (input.whatsapp.trim() && !whatsapp) return { ok: false, message: "رقم واتساب بالصيغة الدولية، مثل 9639XXXXXXXX" };
    const [kind, id] = input.target.split(":");
    const password = input.password.trim();
    const handover = { email: input.email.trim().toLowerCase(), password, target: input.target, name: input.name.trim(), whatsapp };
    let note: string;
    let template: string | undefined;
    if (kind === "app" && isAppId(id)) {
      await createAppLicense(access.sites[0]!.admin, { app: id, name: input.name, storeName: input.storeName, email: input.email, password, days: input.days, whatsapp, actor: access.email });
      note = input.days === null ? "نسخة دائمة. تعمل كلمة المرور على أول جهاز يُدخلها." : "تعمل كلمة المرور على أول جهاز يُدخلها، وتبدأ المدة من تلك اللحظة.";
    } else if (kind === "site" && isEditionId(id)) {
      const site = access.sites.find((s) => s.id === id);
      if (!site) return { ok: false, message: "هذا الموقع غير موصول بغرفة التحكم" };
      const trade = input.trade && !input.employee ? galleryFor(id).find((t) => t.id === input.trade) : null;
      if (trade === undefined) return { ok: false, message: "هذا القالب لا يناسب هذا الموقع" };
      const r = await createSiteAccount(site.admin, { name: input.name, email: input.email, password, storeName: input.employee ? null : input.storeName, section: id, whatsapp, actor: access.email });
      note = input.employee
        ? "حساب موظف بلا متجر: يضيفه صاحب المتجر ببريده من صفحة «الفريق»."
        : `الزبون رقم ${r.customerNo}، وبدأت تجربته الآن.`;
      if (trade && r.tenantId) {
        // الحساب أُنشئ وصار صالحاً للتسليم: تعذّر القالب لا يلغيه، بل يُقال
        const applied = await applyTemplateNamed(site, r.tenantId, trade.name, { email: access.email }).catch((error: unknown) => (console.error("template for new account", error), false));
        note += applied ? ` حسابه جاهز على قالب «${trade.name}».` : ` تعذر تطبيق قالب «${trade.name}»: طبّقه من صفحته.`;
        if (applied) template = trade.name;
      }
      if (!r.created) {
        revalidatePath("/admin", "layout");
        return { ok: true, handover: { ...handover, password: null, template, note: `${note} البريد مسجل من قبل، فأُضيف له المتجر وبقيت كلمة مروره القديمة.` } };
      }
    } else return { ok: false, message: "اختر التطبيق أو الموقع" };
    revalidatePath("/admin", "layout");
    return { ok: true, handover: { ...handover, note, template } };
  } catch (error) {
    return failed(error);
  }
}

export async function appLicenseOpAction(id: string, op: AppLicenseOp): Promise<AppsResult> {
  try {
    const access = await console_();
    if (!APP_LICENSE_OPS.includes(op)) return { ok: false, message: "إجراء غير معروف" };
    await runAppLicenseOp(access.sites[0]!.admin, id, op, access.email);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

const handoverOf = (l: AppLicense, password: string, note: string): Handover => ({ email: l.email!, password, target: `app:${l.app}`, name: l.customerName, whatsapp: l.whatsapp, note });

/** days: عدد أيام، أو null = دائمة. */
export async function renewAppAction(id: string, days: Term): Promise<AppsResult> {
  try {
    const access = await console_();
    await renewAppLicense(access.sites[0]!.admin, id, days, access.email);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

/** صاحب تجربة يصبح زبوناً: بريد وكلمة مرور وقرار المدة. */
export async function approveTrialAction(id: string, input: { email: string; password: string; days: Term }): Promise<AppsResult> {
  try {
    const access = await console_();
    const password = input.password.trim();
    const l = await approveTrial(access.sites[0]!.admin, id, { ...input, password }, access.email);
    revalidatePath("/admin", "layout");
    return { ok: true, handover: handoverOf(l, password, "يُدخلهما على جهازه نفسه فيكمل على ما سجّله في التجربة.") };
  } catch (error) {
    return failed(error);
  }
}

export async function newAppPasswordAction(id: string): Promise<AppsResult> {
  try {
    const access = await console_();
    const password = suggestPassword();
    const l = await resetAppPassword(access.sites[0]!.admin, id, password, access.email);
    revalidatePath("/admin", "layout");
    return { ok: true, handover: handoverOf(l, password, "تعمل على أول جهاز يُدخلها. الجهاز السابق يتوقف عند أول اتصال له بالإنترنت.") };
  } catch (error) {
    return failed(error);
  }
}

export async function appFeatureAction(id: string, feature: string, enabled: boolean): Promise<AppsResult> {
  try {
    const access = await console_();
    await setAppFeature(access.sites[0]!.admin, id, feature, enabled, access.email);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

/** نص فارغ يسحب الرسالة. */
export async function appNoticeAction(id: string, text: string): Promise<AppsResult> {
  try {
    const access = await console_();
    await setAppNotice(access.sites[0]!.admin, id, text, access.email);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}
