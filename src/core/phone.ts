/** رقم واتساب بالصيغة الدولية كما يكتبه الناس: 09XXXXXXXX السوري، ‏+963، ‏00963، ‏0963. null = ليس رقماً صالحاً. */
export function whatsappNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^0+(?=963)/, "").replace(/^00/, "").replace(/^0(?=9\d{8}$)/, "963");
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}
