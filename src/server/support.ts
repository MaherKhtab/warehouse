// رابط واتساب الدعم (SUPPORT_WHATSAPP) برسالة جاهزة، أو null حين لا رقم مضبوطاً.
export function supportLink(message: string, phone = process.env.SUPPORT_WHATSAPP ?? ""): string | null {
  const digits = phone.replace(/\D/g, "");
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;
}
