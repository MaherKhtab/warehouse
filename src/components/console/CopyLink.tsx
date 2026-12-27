"use client";
import { useState } from "react";

export function CopyLink({ url, label }: { url: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="kx-btn sm"
      onClick={async () => {
        await navigator.clipboard.writeText(url);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      {done ? "نُسخ الرابط" : label}
    </button>
  );
}
