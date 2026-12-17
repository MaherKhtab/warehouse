// المبالغ الدقيقة (bigint) — تقريب مطابق لـ round(numeric) في PostgreSQL، بلا أرقام عشرية عائمة.
import { describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { currencyDecimals, DEFAULT_BASE_CURRENCY, normalizeCurrency } from "../src/core/accounting/currency";
import { convertToBase, exceedsDecimals, formatMoney, parseMoney, roundMoney, sumMoney } from "../src/core/accounting/money";

const m = (v: string) => parseMoney(v);

describe("money", () => {
  it("parses database numerics and formats with fixed decimals", () => {
    expect(formatMoney(m("100.0000"))).toBe("100.0000");
    expect(formatMoney(m("1250.5"), 2)).toBe("1250.50");
    expect(formatMoney(m("-7.25"), 2)).toBe("-7.25");
    expect(formatMoney(m("12"), 0)).toBe("12");
    expect(formatMoney(sumMoney([m("0.1"), m("0.2")]), 2)).toBe("0.30"); // لا 0.30000000000000004
  });

  it("rejects malformed amounts and extra decimals instead of rounding silently", () => {
    for (const bad of ["", "abc", "1.2.3", "1e5", "1.00001"]) {
      expect(() => parseMoney(bad), bad).toThrow(DomainError);
    }
    expect(() => parseMoney(0.1 + 0.2)).toThrow(DomainError);
  });

  it("rounds half away from zero like PostgreSQL", () => {
    expect(formatMoney(roundMoney(m("0.005"), 2))).toBe("0.0100");
    expect(formatMoney(roundMoney(m("-0.005"), 2))).toBe("-0.0100");
    expect(formatMoney(roundMoney(m("1.0049"), 2))).toBe("1.0000");
    expect(formatMoney(roundMoney(m("2.5"), 0))).toBe("3.0000");
    expect(exceedsDecimals(m("1.005"), 2)).toBe(true);
    expect(exceedsDecimals(m("1.005"), 3)).toBe(false);
  });

  it("converts foreign amounts to the base currency with rounding to its decimals", () => {
    expect(formatMoney(convertToBase(m("0.33"), "13000.5", 2))).toBe("4290.1700"); // 4290.165 ← نصف بعيداً عن الصفر
    expect(formatMoney(convertToBase(m("-0.34"), "13000.5", 2))).toBe("4420.1700"); // القيمة المطلقة
    expect(formatMoney(convertToBase(m("1"), "0.0000000001", 2))).toBe("0.0000");
    expect(() => convertToBase(m("1"), "0", 2)).toThrow(DomainError);
    expect(() => convertToBase(m("1"), "1.00000000001", 2)).toThrow(DomainError);
  });

  it("defaults to the Syrian pound and knows each currency's decimals", () => {
    expect(DEFAULT_BASE_CURRENCY).toBe("SYP");
    expect(currencyDecimals("SYP")).toBe(2);
    expect(currencyDecimals("KWD")).toBe(3);
    expect(currencyDecimals("JPY")).toBe(0);
    expect(normalizeCurrency(" usd ")).toBe("USD");
    expect(normalizeCurrency("US")).toBeNull();
  });
});
