// الحاسبة الصوتية والرسائل الجاهزة لواتساب — دوال نقية.
import { describe, expect, it } from "vitest";
import { calculate, spokenResult } from "../src/lib/voice/calculator";
import { installmentReminder, invoiceMessage, normalizePhone, statementMessage, whatsappLink } from "../src/core/accounting/whatsapp";

const v = (s: string, rate?: number) => calculate(s, { rate })?.value;

describe("voice calculator", () => {
  it("understands digits and symbols", () => {
    expect(v("3 * 2500")).toBe(7500);
    expect(v("3×2500+10%")).toBe(8250);
    expect(v("1,250,000 / 4")).toBe(312500);
    expect(v("100 - 15%")).toBe(85);
    expect(v("١٢ × ٣")).toBe(36);
  });

  it("understands spoken Arabic in fusha and Levantine", () => {
    expect(v("ثلاثة ضرب ألفين وخمسمية")).toBe(7500);
    expect(v("تلاتة ضرب الفين وخمسمية زائد عشرة بالمية")).toBe(8250);
    expect(v("خمسة وعشرين زائد مية وخمسين")).toBe(175);
    expect(v("مليون ونص على تلاتة")).toBe(500000);
    expect(v("عشرين بالمية من مليون ونص")).toBe(300000);
    expect(v("كم ستة عشر ضرب اربعطعش")).toBe(224);
    expect(v("تلات مية وخمسين ناقص خمسين")).toBe(300);
    expect(v("3 آلاف و 500 زائد 2")).toBe(3502);
    expect(v("2.5 مليون ناقص 500 الف")).toBe(2_000_000);
  });

  it("converts between dollars and the base currency with the given rate", () => {
    const r = calculate("كم مية دولار بالليرة", { rate: 148 })!;
    expect(r).toMatchObject({ value: 14800, currency: "BASE" });
    expect(calculate("كم 29600 ليرة بالدولار", { rate: 148 })).toMatchObject({ value: 200, currency: "USD" });
    expect(spokenResult(r)).toBe("النتيجة 14800 ليرة");
  });

  it("returns null when there is nothing to compute, and refuses division by zero", () => {
    expect(calculate("مرحبا كيف الحال")).toBeNull();
    expect(calculate("5 على 0")).toBeNull();
    expect(calculate("ضرب")).toBeNull();
  });
});

describe("whatsapp messages", () => {
  it("normalizes Syrian and international phone numbers", () => {
    expect(normalizePhone("0933 123 456")).toBe("963933123456");
    expect(normalizePhone("+963 933-123-456")).toBe("963933123456");
    expect(normalizePhone("00905321234567")).toBe("905321234567");
    expect(normalizePhone("٠٩٤٤١٢٣٤٥٦")).toBe("963944123456");
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });

  it("builds wa.me links with the message encoded", () => {
    expect(whatsappLink("0933123456", "مرحبا")).toBe(`https://wa.me/963933123456?text=${encodeURIComponent("مرحبا")}`);
    expect(whatsappLink(null, "x")).toBe("https://wa.me/?text=x");
  });

  it("writes clear Arabic messages", () => {
    const ctx = { storeName: "أدوات النور", currency: "ل.س" };
    const inv = invoiceMessage(ctx, { number: "S-12", date: "2026-12-22", total: "125000", openAmount: "25000", partyName: "أبو أحمد", lines: [{ label: "طقم كاسات", quantity: "2.0000", total: "125000" }] });
    expect(inv).toContain("فاتورتكم رقم S-12");
    expect(inv).toContain("• طقم كاسات × 2 = 125,000");
    expect(inv).toContain("المتبقي: 25,000 ل.س");
    expect(inv.endsWith("— أدوات النور")).toBe(true);
    expect(statementMessage(ctx, { partyName: "أبو أحمد", balance: "-5000", asOf: "2026-12-22" })).toContain("رصيدكم لدينا: 5,000 ل.س");
    expect(installmentReminder(ctx, { partyName: "س", invoiceNumber: "S-1", seq: 2, dueDate: "2026-12-01", remaining: "300", overdue: true })).toContain("استحق بتاريخ 2026-12-01");
  });
});
