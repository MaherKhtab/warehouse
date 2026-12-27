"use client";
// خانة رقم متحكَّم بها: تُبقي ما يُكتب كما هو أثناء الكتابة («1.» في الطريق إلى «1.5»، والخانة الفارغة قبل رقم جديد)،
// وتُبلغ بالرقم حين يصح. تحويل كل ضغطة إلى رقم مباشرة كان يمنع كتابة الكسور كلياً.
import { useState, type InputHTMLAttributes } from "react";
import { parseNumber } from "@/lib/numbers";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min"> & {
  value: number;
  onValue: (n: number) => void;
  min?: number;
};

export function NumberInput({ value, onValue, min = 0, ...props }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      {...props}
      value={draft ?? String(value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseNumber(e.target.value);
        if (n !== null && n >= min) onValue(n);
      }}
      onBlur={() => setDraft(null)} // ما لم يكتمل يعود لآخر رقم صحيح
    />
  );
}
