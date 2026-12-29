"use client";
// التحكم بتطبيق زبون واحد عن بُعد: ميزاته، ورسالة تظهر داخل تطبيقه. تصل عند اتصال جهازه بالإنترنت.
import { useState, useTransition } from "react";
import type { AppsResult } from "@/server/actions/apps";
import { appFeatureAction, appNoticeAction } from "@/server/actions/apps";
import { playCue } from "@/lib/sound";
import { Switch } from "./Switch";

export interface AppFeatureRow { id: string; label: string; group: string; description: string; on: boolean }

export function AppFeatures({ id, features }: { id: string; features: readonly AppFeatureRow[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const groups = [...new Set(features.map((f) => f.group))];
  const set = (f: AppFeatureRow, on: boolean) => {
    setBusy(f.id);
    setError(null);
    start(async () => {
      const r: AppsResult = await appFeatureAction(id, f.id, on);
      playCue(r.ok ? "success" : "error");
      if (!r.ok) setError(r.message);
      setBusy(null);
    });
  };
  return (
    <>
      {error ? <p className="kx-bad" role="alert">{error}</p> : null}
      <div className="kx-cols">
        {groups.map((g) => (
          <section key={g} className="kx-panel" aria-label={g}>
            <h2>{g}</h2>
            <ul>
              {features.filter((f) => f.group === g).map((f) => (
                <li key={f.id} className="kx-set">
                  <div><b>{f.label}</b><p>{f.description}</p></div>
                  <Switch checked={busy === f.id ? !f.on : f.on} disabled={busy !== null} onChange={(on) => set(f, on)} label={`${f.label}: ${f.on ? "مفعّلة" : "مقفلة"}`} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

export function AppNoticeForm({ id, notice }: { id: string; notice: string | null }) {
  const [text, setText] = useState(notice ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = (value: string) =>
    start(async () => {
      const r = await appNoticeAction(id, value);
      playCue(r.ok ? "success" : "error");
      setError(r.ok ? null : r.message);
      if (r.ok) setText(value);
    });
  return (
    <form className="in kx-stack" onSubmit={(e) => { e.preventDefault(); send(text.trim()); }}>
      <p className="kx-dim">تظهر أعلى تطبيقه حتى يضغط «قرأتها»: تحديث جديد، تذكير بالتجديد، أو أي خبر.</p>
      <textarea className="kx-input" rows={3} maxLength={500} aria-label="نص الرسالة" value={text} onChange={(e) => setText(e.target.value)} />
      {error ? <p className="kx-bad" role="alert">{error}</p> : null}
      <span className="kx-picks">
        <button className="kx-btn sm gold" disabled={pending || !text.trim() || text.trim() === notice}>{pending ? "تُرسل…" : "أرسلها إلى تطبيقه"}</button>
        {notice ? <button type="button" className="kx-btn sm" disabled={pending} onClick={() => send("")}>اسحبها</button> : null}
      </span>
    </form>
  );
}
