"use client";
// من يفتح غرفة التحكم هو مالك المنصة: زياراته لصفحات القوالب على هذا الموقع لا تُحسب.
import { useEffect } from "react";
import { markOwnerDevice } from "@/components/gallery/visits";

export function OwnerDevice() {
  useEffect(markOwnerDevice, []);
  return null;
}
