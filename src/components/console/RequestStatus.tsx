"use client";
import { useState, useTransition } from "react";
import type { RequestStatus as Status } from "@/core/services/console";
import { consoleRequestStatusAction } from "@/server/actions/console";

export function RequestStatus({ topic, planned }: { topic: string; planned: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const set = (status: Status) =>
    start(async () => {
      const r = await consoleRequestStatusAction(topic, status);
      setError(r.kind === "error" ? r.message : null);
    });
  return (
    <span className="kx-picks end">
      {error ? <span className="kx-bad" role="alert">{error}</span> : null}
      {planned ? null : <button type="button" className="kx-btn sm" disabled={pending} onClick={() => set("planned")}>أعمل عليه</button>}
      <button type="button" className="kx-btn sm gold" disabled={pending} onClick={() => set("done")}>أُنجز</button>
      <button type="button" className="kx-btn sm bare" disabled={pending} onClick={() => set("declined")}>لن أنفّذه</button>
    </span>
  );
}
