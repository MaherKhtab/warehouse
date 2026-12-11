// فحص صحة الاستضافة (Render healthCheckPath): لا يلمس قاعدة البيانات ولا الجلسة،
// حتى لا توقظ الفحوصات الدورية قاعدة Neon فتمنعها من النوم وتستهلك ساعات الحوسبة.
export function GET(): Response {
  return new Response("ok", { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}
