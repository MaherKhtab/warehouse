"use client";
// مفاتيح ميزات زبون واحد: تحديث فوري يُصحَّح من الخادم، وما له أثر على بياناته يطلب تأكيداً.
import { useState, useTransition } from "react";
import type { EditionId } from "@/core/editions";
import type { FeatureId } from "@/core/features";
import { IDLE } from "@/lib/action-state";
import { playCue } from "@/lib/sound";
import { setTenantFeatureDraftAwareAction } from "@/server/actions/customization";
import { Switch } from "./Switch";

export interface FeatureRow {
  id: FeatureId;
  label: string;
  group: string;
  description: string;
  on: boolean;
  until: string | null;
}

export function FeatureSwitches({ site, tenantId, features }: { site: EditionId; tenantId: string; features: readonly FeatureRow[] }) {
  const [busy, setBusy] = useState<FeatureId | null>(null);
  const [error, setError] = useState<{ id: FeatureId; text: string } | null>(null);
  const [ask, setAsk] = useState<{ id: FeatureId; token: string; warnings: readonly string[] } | null>(null);
  const [, start] = useTransition();
  const groups = [...new Set(features.map((f) => f.group))];

  function set(f: FeatureRow, on: boolean, token?: string) {
    setBusy(f.id);
    setError(null);
    setAsk(null);
    start(async () => {
      const fd = new FormData();
      fd.set("site", site);
      fd.set("tenantId", tenantId);
      fd.set("feature", f.id);
      fd.set("enabled", String(on));
      if (token) fd.set("confirmToken", token);
      const r = await setTenantFeatureDraftAwareAction(IDLE, fd);
      setBusy(null);
      playCue(r.status === "ok" ? "success" : "error");
      if (r.status === "confirm") setAsk({ id: f.id, token: r.token, warnings: r.warnings });
      else if (r.status === "error") setError({ id: f.id, text: r.message });
    });
  }

  return (
    <div className="kx-cols">
      {groups.map((g) => (
        <section key={g} className="kx-panel" aria-label={g}>
          <h2>{g}</h2>
          <ul>
            {features.filter((f) => f.group === g).map((f) => (
              <li key={f.id} className="kx-set">
                <div>
                  <b>{f.label}</b>
                  {f.until ? <span className="kx-tag gold">حتى {f.until}</span> : null}
                  <p>{f.description}</p>
                </div>
                <Switch checked={busy === f.id ? !f.on : f.on} disabled={busy !== null} onChange={(on) => set(f, on)} label={`${f.label}: ${f.on ? "مفعّلة" : "مقفلة"}`} />
                {error?.id === f.id ? <p className="kx-bad wide" role="alert">{error.text}</p> : null}
                {ask?.id === f.id ? (
                  <div className="kx-warn wide" role="alert">
                    {ask.warnings.map((w) => <p key={w}>{w}</p>)}
                    <span className="kx-picks">
                      <button type="button" className="kx-btn sm gold" onClick={() => set(f, !f.on, ask.token)}>أكمل رغم ذلك</button>
                      <button type="button" className="kx-btn sm" onClick={() => setAsk(null)}>إلغاء</button>
                    </span>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
