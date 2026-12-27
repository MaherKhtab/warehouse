// هواتف المحل: عنوان على شبكة الواي فاي يفتح هذا التطبيق نفسه وبياناته نفسها، بالبريد وكلمة المرور نفسيهما، وبلا إنترنت.
// لا نسخ ولا مزامنة: كل هاتف يعمل على قاعدة هذا الجهاز مباشرة، فلا تتعارض البيانات ولا تتفرق. مغلق حتى يفتحه صاحب المحل.
import { createServer, connect, type Server } from "node:net";
import { networkInterfaces } from "node:os";
import type { Database } from "@/core/db/types";

const KEY = "desktop_lan";
const store = globalThis as typeof globalThis & { __lan?: Server | null };
const local = () => Number(process.env.PORT ?? 0);
const port = () => local() + 5;

export async function lanEnabled(admin: Database): Promise<boolean> {
  return admin.transaction(async (tx) => (await tx.query<{ value: boolean }>("SELECT value FROM platform_settings WHERE key = $1", [KEY])).rows[0]?.value === true);
}

export async function setLan(admin: Database, on: boolean): Promise<void> {
  if (on) await open();
  else close();
  await admin.transaction((tx) => tx.query("INSERT INTO platform_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [KEY, JSON.stringify(on)]));
}

/** يمرّر الاتصال كما هو إلى الخادم المحلي؛ الدخول والصلاحيات يفرضها التطبيق نفسه كأي زائر. */
export function open(): Promise<void> {
  if (store.__lan) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const server = createServer((phone) => {
      const app = connect(local(), "127.0.0.1");
      const end = () => { phone.destroy(); app.destroy(); };
      phone.on("error", end).on("close", end);
      app.on("error", end).on("close", end);
      phone.pipe(app).pipe(phone);
    });
    server.maxConnections = 200;
    server.once("error", reject);
    server.listen(port(), "0.0.0.0", () => {
      store.__lan = server;
      server.unref();
      resolve();
    });
  });
}

export function close(): void {
  store.__lan?.close();
  store.__lan = null;
}

/** محوّلات وهمية لا يصلها هاتف: آلات افتراضية وVPN. أسماؤها إنجليزية ولو كان ويندوز عربياً. */
const VIRTUAL = /vmware|virtual|vethernet|hyper-v|wsl|docker|vpn|wintun|wireguard|tap-|tun\d|tailscale|zerotier|bluetooth/i;
const WIFI = /wi-?fi|wlan|wireless/i;
const PRIVATE = /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./;

/** عناوين هذا الجهاز على شبكة المحل: الواي فاي أولاً ثم الكبل. */
export function lanUrls(interfaces = networkInterfaces()): string[] {
  return Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([name, list]) => (list ?? []).filter((a) => a.family === "IPv4" && !a.internal && PRIVATE.test(a.address)).map((a) => ({ wifi: WIFI.test(name), address: a.address })))
    .sort((a, b) => Number(b.wifi) - Number(a.wifi))
    .map((a) => `http://${a.address}:${port()}`);
}
