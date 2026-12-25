// الصوت عند الزبائن: السند بجملة، والزبون الجديد — ولا تخمين حين يكون الاسم أو المبلغ غامضاً.
import { describe, expect, it } from "vitest";
import { interpretParty, interpretVoucher } from "../src/lib/voice/parties";

const ctx = {
  parties: [
    { id: "ahmad", name: "أبو أحمد للأدوات" },
    { id: "yas", name: "محلات الياسمين" },
    { id: "noor", name: "معمل النور للزجاجيات" },
    { id: "m1", name: "محمد الحلبي" },
    { id: "m2", name: "محمد الشامي" },
    { id: "six", name: "أبو ستة" },
  ],
  accounts: [{ id: "exp", name: "مصاريف عامة" }, { id: "cap", name: "رأس المال" }],
  expenseAccountId: "exp",
  cash: [{ id: "syp", name: "الصندوق", currency: null }, { id: "usd", name: "صندوق الدولار", currency: "USD" }],
};
const read = (t: string) => {
  const r = interpretVoucher(t, ctx);
  return r.ok ? [r.intent.kind, r.intent.target, r.intent.amount, r.intent.cashAccountId] : r.problem;
};

describe("voucher by voice", () => {
  it("understands receipts and payments in Levantine and written numbers", () => {
    expect(read("قبضت من أبو أحمد خمسين ألف")).toEqual(["receipt", "party:ahmad", 50_000, "syp"]);
    expect(read("دفع الياسمين 125,000 ليرة")).toEqual(["receipt", "party:yas", 125_000, "syp"]);
    expect(read("دفعت لمعمل النور ميتين دولار")).toEqual(["payment", "party:noor", 200, "usd"]);
    expect(read("قبضت من محمد الشامي مليون ونص")).toEqual(["receipt", "party:m2", 1_500_000, "syp"]);
    expect(read("صرفت كهربا تلاتين ألف")).toEqual(["payment", "account:exp", 30_000, "syp"]);
  });

  it("never guesses with people's money", () => {
    expect(read("قبضت من محمد مية ألف")).toContain("أكثر من اسم");
    expect(read("قبضت من أبو خالد مية ألف")).toContain("لم أجد");
    expect(read("قبضت من أبو أحمد")).toContain("المبلغ");
    expect(read("قبضت من أبو أحمد خمسين ألف و 20")).toContain("أكثر من رقم");
    expect(read("أبو أحمد خمسين ألف")).toContain("ابدأ");
    expect(interpretVoucher("قبضت من أبو أحمد 5 دولار", { ...ctx, cash: [ctx.cash[0]!] })).toMatchObject({ ok: false });
  });

  it("does not take a number inside the name for the amount", () => {
    expect(read("قبضت من أبو ستة سبعين ألف")).toEqual(["receipt", "party:six", 70_000, "syp"]);
  });
});

describe("new customer by voice", () => {
  it("splits the name from the phone", () => {
    expect(interpretParty("زبون جديد محلات الياسمين رقمه 0944 300 400")).toEqual({ kind: "customer", name: "محلات الياسمين", phone: "0944300400" });
    expect(interpretParty("أضف مورد معمل النور ٠٩٦٦٧٠٠٨٠٠")).toEqual({ kind: "supplier", name: "معمل النور", phone: "0966700800" });
    expect(interpretParty("زبون جديد أبو محمد")).toEqual({ kind: "customer", name: "أبو محمد", phone: null });
    expect(interpretParty("زبون جديد")).toBeNull();
  });
});
