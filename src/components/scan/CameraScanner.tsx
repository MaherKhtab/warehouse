"use client";
// المسح بكاميرا الجهاز عبر BarcodeDetector الأصلي (بلا مكتبات). الرمز المقروء يمر بنفس مسار ماسح USB.
// عند عدم الدعم (Firefox/Safari القديم) أو رفض الإذن: رسالة عربية واضحة، والمسح اليدوي يبقى متاحاً.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

interface DetectedBarcode {
  rawValue: string;
}
interface Detector {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
type DetectorCtor = (new (opts?: { formats?: string[] }) => Detector) & {
  getSupportedFormats?: () => Promise<string[]>;
};

const WANTED = ["ean_13", "ean_8", "upc_a", "code_128", "qr_code", "code_39", "data_matrix"];

function getDetector(): DetectorCtor | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null;
}

function cameraAvailable(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

function CameraIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

export function CameraScanner({ onCode, label = "مسح بالكاميرا" }: { onCode: (code: string) => void; label?: string }) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => getDetector() !== null && cameraAvailable(),
    () => false,
  );
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // دورة حياة الكاميرا: تُفتح مع النافذة وتُغلق معها دائماً (حتى عند الخطأ)
  useEffect(() => {
    if (!open) return;
    const Ctor = getDetector();
    if (!Ctor) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let cancelled = false;

    (async () => {
      try {
        const supportedFormats = (await Ctor.getSupportedFormats?.()) ?? WANTED;
        const detector = new Ctor({ formats: WANTED.filter((f) => supportedFormats.includes(f)) });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (cancelled) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setMessage("وجّه الكاميرا نحو الباركود");
        const tick = async () => {
          if (cancelled) return;
          try {
            const found = await detector.detect(video);
            const code = found[0]?.rawValue;
            if (code) {
              onCodeRef.current(code);
              setOpen(false);
              return;
            }
          } catch {
            // إطار غير جاهز: نتابع
          }
          timer = window.setTimeout(() => void tick(), 180);
        };
        void tick();
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        setMessage(
          name === "NotAllowedError"
            ? "لم يُسمح باستخدام الكاميرا. فعّل الإذن من إعدادات المتصفح."
            : name === "NotFoundError"
              ? "لا توجد كاميرا على هذا الجهاز."
              : "تعذر تشغيل الكاميرا (تتطلب اتصالاً آمناً HTTPS أو localhost).",
        );
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!supported) {
            setMessage("متصفحك لا يدعم المسح بالكاميرا. استخدم قارئ الباركود أو اكتب الرمز (يدعمه Chrome وEdge على أندرويد وسطح المكتب).");
            return;
          }
          setMessage("جارٍ تشغيل الكاميرا…");
          setOpen(true);
        }}
        aria-label={label}
        title={label}
        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-ink-700 ring-1 ring-ink-900/10 transition-colors hover:ring-ink-900/25"
      >
        <CameraIcon />
      </button>
      {!open && message && !supported ? (
        <p role="status" className="basis-full text-xs text-ink-500">
          {message}
        </p>
      ) : null}
      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        aria-label="المسح بالكاميرا"
        className="dialog-pop m-auto w-[min(28rem,calc(100vw-2rem))] overflow-hidden rounded-3xl bg-ink-950 p-0 text-white shadow-2xl backdrop:bg-ink-950/60"
      >
        <div className="space-y-3 p-4">
          <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black">
            <video ref={videoRef} muted playsInline className="size-full object-cover" />
            {/* إطار التصويب */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-[12%] top-1/2 h-1/3 -translate-y-1/2 rounded-xl ring-2 ring-brand-400/80" />
          </div>
          <p className="text-sm text-ink-300" role="status">
            {message}
          </p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-full rounded-xl px-4 py-2.5 text-sm font-medium ring-1 ring-white/15 hover:bg-white/5"
          >
            إغلاق
          </button>
        </div>
      </dialog>
    </>
  );
}
