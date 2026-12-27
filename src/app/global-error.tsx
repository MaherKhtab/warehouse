"use client";
// آخر خط دفاع: خطأ في هيكل الموقع نفسه. بلا أنماط ولا مكونات مشتركة (قد تكون هي سبب الخطأ).
import { useEffect } from "react";

export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const button = { font: "inherit", fontWeight: 600, padding: "0.7rem 1.4rem", borderRadius: 10, border: 0, cursor: "pointer" } as const;
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#08132d", color: "#eef3fa", fontFamily: "'Segoe UI', Tahoma, system-ui, sans-serif", textAlign: "center" }}>
        <main style={{ padding: 24, maxWidth: 420 }}>
          <title>لحظة من فضلك</title>
          <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>تعذر فتح الموقع الآن</h1>
          <p style={{ color: "#b3c3d8", lineHeight: 1.8, margin: "0 0 24px" }}>قد يكون الاتصال ضعيفاً أو الخادم يستيقظ. بياناتك محفوظة.</p>
          <button type="button" onClick={() => retry()} style={{ ...button, background: "#f1c682", color: "#060e22", marginInlineEnd: 8 }}>
            أعد المحاولة
          </button>
          <button type="button" onClick={() => location.reload()} style={{ ...button, background: "#112a50", color: "#eef3fa" }}>
            إعادة التحميل
          </button>
          {error.digest ? <p style={{ color: "#93a8c4", fontSize: 12, marginTop: 24 }}>للدعم: {error.digest}</p> : null}
        </main>
      </body>
    </html>
  );
}
