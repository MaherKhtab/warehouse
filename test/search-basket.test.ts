// سلة البيع بالصوت: عدة أصناف بكمياتها في جملة واحدة، وأوامر الكاشير.
import { describe, expect, it } from "vitest";
import { parseBasket, posCommand } from "../src/lib/search/basket";
import { SearchIndex } from "../src/lib/search/engine";

const ITEMS = [
  "طقم كاسات شاي أزرق 6 قطع",
  "طقم كاسات شاي أحمر 6 قطع",
  "صحن عشاء كبير أبيض",
  "صحن حلو صغير أبيض",
  "طنجرة جرانيت 24 سم",
  "طنجرة جرانيت 28 سم",
  "غلاية كهربائية 1.7 لتر",
  "صابون غار",
  "علبة حفظ طعام",
].map((name, i) => ({ id: i, name }));
const index = new SearchIndex(ITEMS, (i) => ({ name: i.name }));
const read = (t: string) => parseBasket(t, index).lines.map((l) => `${l.quantity}×${l.item.name}`);

describe("a whole basket in one sentence", () => {
  it.each([
    ["تنين طقم كاسات زرقا وتلات صحون كبيرة وغلاية", ["2×طقم كاسات شاي أزرق 6 قطع", "3×صحن عشاء كبير أبيض", "1×غلاية كهربائية 1.7 لتر"]],
    ["ضيف خمس حبات صابون غار", ["5×صابون غار"]],
    ["طنجرة 24 سم وطنجرة 28 سم", ["1×طنجرة جرانيت 24 سم", "1×طنجرة جرانيت 28 سم"]],
    ["صحنين كبار", ["2×صحن عشاء كبير أبيض"]],
    ["علبتين حفظ طعام وصابون", ["2×علبة حفظ طعام", "1×صابون غار"]],
    ["كاسات حمرا عدد 4", ["4×طقم كاسات شاي أحمر 6 قطع"]],
    ["٣ غلايات", ["3×غلاية كهربائية 1.7 لتر"]],
    ["طقم كاسات أحمر 6 قطع", ["1×طقم كاسات شاي أحمر 6 قطع"]],
  ])("«%s»", (said, lines) => expect(read(said)).toEqual(lines));

  it("never guesses between two equal items: it asks", () => {
    const l = parseBasket("تلاتة طقم كاسات", index).lines[0]!;
    expect(l.quantity).toBe(3);
    expect(l.sure).toBe(false);
    expect(l.alternatives.map((a) => a.id).sort()).toEqual([0, 1]);
  });

  it("says what it did not recognise, and adds the rest", () => {
    const b = parseBasket("تنين صابون ودراجة", index);
    expect(b.lines.map((l) => l.item.name)).toEqual(["صابون غار"]);
    expect(b.unknown.join(" ")).toContain("دراجه");
  });
});

describe("cashier commands", () => {
  it.each([
    ["فرّغ السلة", { type: "clear" }],
    ["احذف الأخير", { type: "undo" }],
    ["أتمم البيع", { type: "pay" }],
    ["قديش المجموع", { type: "total" }],
    ["آجل", { type: "mode", mode: "credit" }],
    ["كاش", { type: "mode", mode: "cash" }],
    ["خصم خمسة آلاف", { type: "discount", amount: 5000 }],
  ])("«%s»", (said, cmd) => expect(posCommand(said)).toEqual(cmd));
  it("an item is not a command", () => {
    expect(posCommand("صحن كبير")).toBeNull();
    expect(posCommand("سجل تلات صحون")).toBeNull();
  });
});
