// رسائل واتساب جاهزة للعميل والمورد: فاتورة، كشف حساب، تذكير قسط، شيك مستحق، عرض سعر.
// بلا خادم ولا مفاتيح: رابط wa.me يفتح محادثة الرقم برسالة مكتوبة، والمرسل يراجعها قبل الإرسال.
// وحدة نقية (تعمل في الخادم والمتصفح).

/** يوحّد رقم الهاتف للصيغة الدولية بلا +: «0933 123 456» ← 963933123456. الرمز الافتراضي سوريا. */
export function normalizePhone(raw: string | null | undefined, defaultCountry = "963"): string | null {
  if (!raw) return null;
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\d+]/g, "");
  if (!digits) return null;
  let n = digits.startsWith("+") ? digits.slice(1) : digits.startsWith("00") ? digits.slice(2) : digits;
  n = n.replace(/\D/g, "");
  if (n.startsWith("0")) n = defaultCountry + n.replace(/^0+/, "");
  else if (n.length <= 9) n = defaultCountry + n; // 933123456 بلا صفر
  return n.length >= 10 && n.length <= 15 ? n : null;
}

/** رابط واتساب: برقم يفتح محادثته، وبلا رقم يفتح اختيار جهة الاتصال. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  const n = normalizePhone(phone);
  const q = `text=${encodeURIComponent(text)}`;
  return n ? `https://wa.me/${n}?${q}` : `https://wa.me/?${q}`;
}

/** مبلغ بفواصل وخانات العملة: 1250000 ← «1,250,000». */
export function moneyWords(value: string | number, decimals = 0): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

export interface MessageContext {
  storeName: string;
  currency: string;
  decimals?: number;
}

const sign = (ctx: MessageContext) => `\n\n— ${ctx.storeName}`;
const amount = (v: string | number, ctx: MessageContext) => `${moneyWords(v, ctx.decimals ?? 0)} ${ctx.currency}`;

export function invoiceMessage(
  ctx: MessageContext,
  inv: { number: string; date: string; total: string; openAmount?: string; partyName?: string | null; lines?: readonly { label: string; quantity: string; total: string }[] },
): string {
  const lines = (inv.lines ?? []).slice(0, 15).map((l) => `• ${l.label} × ${Number(l.quantity)} = ${moneyWords(l.total, ctx.decimals ?? 0)}`);
  const open = inv.openAmount && Number(inv.openAmount) > 0 ? `\nالمتبقي: ${amount(inv.openAmount, ctx)}` : "";
  return [
    `${inv.partyName ? `مرحباً ${inv.partyName}،\n` : ""}فاتورتكم رقم ${inv.number} بتاريخ ${inv.date}`,
    ...(lines.length ? ["", ...lines] : []),
    "",
    `الإجمالي: ${amount(inv.total, ctx)}${open}`,
    "شكراً لتعاملكم معنا.",
  ].join("\n") + sign(ctx);
}

export function statementMessage(ctx: MessageContext, s: { partyName: string; balance: string; asOf: string; lastLines?: readonly { date: string; text: string; amount: string }[] }): string {
  const b = Number(s.balance);
  const status = b === 0 ? "حسابكم مسدَّد بالكامل." : b > 0 ? `الرصيد المستحق عليكم: ${amount(Math.abs(b), ctx)}` : `رصيدكم لدينا: ${amount(Math.abs(b), ctx)}`;
  const recent = (s.lastLines ?? []).slice(-5).map((l) => `• ${l.date} ${l.text}: ${moneyWords(l.amount, ctx.decimals ?? 0)}`);
  return [`مرحباً ${s.partyName}،`, `كشف حسابكم حتى ${s.asOf}:`, status, ...(recent.length ? ["", "آخر الحركات:", ...recent] : [])].join("\n") + sign(ctx);
}

export function installmentReminder(
  ctx: MessageContext,
  i: { partyName: string; invoiceNumber: string; seq: number; dueDate: string; remaining: string; overdue: boolean },
): string {
  return [
    `مرحباً ${i.partyName}،`,
    i.overdue
      ? `نذكّركم بأن القسط رقم ${i.seq} من فاتورة ${i.invoiceNumber} استحق بتاريخ ${i.dueDate}.`
      : `نذكّركم بموعد القسط رقم ${i.seq} من فاتورة ${i.invoiceNumber} بتاريخ ${i.dueDate}.`,
    `المبلغ: ${amount(i.remaining, ctx)}`,
    "نشكر التزامكم.",
  ].join("\n") + sign(ctx);
}

export function chequeReminder(ctx: MessageContext, c: { partyName: string; chequeNumber: string; dueDate: string; amount: string; bounced?: boolean }): string {
  return [
    `مرحباً ${c.partyName}،`,
    c.bounced
      ? `نعلمكم بأن الشيك رقم ${c.chequeNumber} بمبلغ ${amount(c.amount, ctx)} أُعيد من البنك. نرجو التواصل لتسويته.`
      : `نذكّركم بأن الشيك رقم ${c.chequeNumber} بمبلغ ${amount(c.amount, ctx)} يستحق بتاريخ ${c.dueDate}.`,
  ].join("\n") + sign(ctx);
}

export function quoteMessage(
  ctx: MessageContext,
  q: { number: string; customerName: string | null; total: string; validUntil: string | null; lines: readonly { label: string; quantity: string; total: string }[] },
): string {
  const lines = q.lines.slice(0, 20).map((l) => `• ${l.label} × ${Number(l.quantity)} = ${moneyWords(l.total, ctx.decimals ?? 0)}`);
  return [
    `${q.customerName ? `مرحباً ${q.customerName}،\n` : ""}عرض سعر رقم ${q.number}:`,
    "",
    ...lines,
    "",
    `الإجمالي: ${amount(q.total, ctx)}`,
    q.validUntil ? `العرض صالح حتى ${q.validUntil}.` : "",
  ]
    .filter((x, i, a) => x !== "" || a[i - 1] !== "")
    .join("\n")
    .trim() + sign(ctx);
}
