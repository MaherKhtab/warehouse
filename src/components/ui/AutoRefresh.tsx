"use client";
// تحديث حي هادئ: يعيد جلب بيانات الخادم كل N ثانية ما دام التبويب ظاهراً والمستخدم نشطاً،
// ويتوقف بعد دقيقتين بلا تفاعل حتى لا يُبقي قاعدة البيانات مستيقظة.
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useActiveInterval } from "@/lib/use-active-interval";

export function AutoRefresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  useActiveInterval(refresh, seconds * 1000);
  return null;
}
