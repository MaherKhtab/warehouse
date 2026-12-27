// المفتاح العام لتوقيع الشهادات: يأخذه desktop/build.mjs ويبنيه داخل التطبيق، فلا يقبل شهادة من أي خادم آخر.
import { connection } from "next/server";
import { DESKTOP } from "@/core/edition";
import { licensePublicKey } from "@/server/license-signer";

export async function GET(): Promise<Response> {
  await connection();
  return DESKTOP ? new Response(null, { status: 404 }) : Response.json({ publicKey: licensePublicKey() });
}
