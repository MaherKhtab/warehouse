"use client";
import { useState } from "react";
import { SayButton } from "./SayButton";

export function ApplyTemplate({ name, customers, many }: { name: string; customers: readonly { ref: string; no: number; name: string }[]; many: boolean }) {
  const [to, setTo] = useState("");
  return (
    <span className="kx-picks">
      <select className="kx-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label={`الزبون الذي يُطبَّق عليه «${name}»`}>
        <option value="">اختر زبوناً…</option>
        {customers.map((c) => <option key={c.ref} value={c.ref}>{c.no} — {c.name}</option>)}
      </select>
      <SayButton say={`طبّق قالب ${name}`} target={to} many={many} gold disabled={!to}>طبّقه عليه</SayButton>
    </span>
  );
}
