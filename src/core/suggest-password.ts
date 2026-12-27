// كلمة مرور مقترحة تُملى بالهاتف وتُكتب من واتساب بلا التباس: بلا 0/O و1/I/L، في ثلاث مجموعات (نحو 59 بتاً عشوائياً).
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function suggestPassword(): string {
  const out: string[] = [];
  while (out.length < 12) {
    for (const b of crypto.getRandomValues(new Uint8Array(24))) {
      // رفض ما فوق آخر مضاعف حتى تتساوى الأحرف احتمالاً
      if (b < 256 - (256 % ALPHABET.length) && out.length < 12) out.push(ALPHABET[b % ALPHABET.length]!);
    }
  }
  return [0, 4, 8].map((i) => out.slice(i, i + 4).join("")).join("-");
}
