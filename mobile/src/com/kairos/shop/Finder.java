package com.kairos.shop;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** يبحث عن تطبيق كايروس المفتوح على أجهزة الشبكة نفسها: لا رموز ولا كتابة عناوين. */
final class Finder {
  /** منفذ الهواتف لتطبيق المستودع ثم المحاسبة (desktop/build.mjs + 5)، والتالي له إن كان مشغولاً. */
  private static final int[] PORTS = {47315, 47355, 47316, 47356};

  static JSONArray find() throws Exception {
    List<String> hosts = new ArrayList<>();
    for (NetworkInterface card : Collections.list(NetworkInterface.getNetworkInterfaces())) {
      if (!card.isUp() || card.isLoopback()) continue;
      for (InterfaceAddress a : card.getInterfaceAddresses()) {
        InetAddress ip = a.getAddress();
        if (!(ip instanceof Inet4Address) || !ip.isSiteLocalAddress()) continue;
        String base = ip.getHostAddress().replaceAll("\\d+$", "");
        for (int i = 1; i < 255; i++) if (!hosts.contains(base + i)) hosts.add(base + i);
      }
    }
    List<JSONObject> found = Collections.synchronizedList(new ArrayList<>());
    ExecutorService pool = Executors.newFixedThreadPool(96);
    for (int port : PORTS) for (String host : hosts) pool.execute(() -> {
      JSONObject shop = probe(host, port, 700);
      if (shop != null) found.add(shop);
    });
    pool.shutdown();
    pool.awaitTermination(25, TimeUnit.SECONDS);
    return new JSONArray(found);
  }

  /** تطبيق كايروس على هذا العنوان؟ يعيد اسمه، أو null. */
  static JSONObject probe(String host, int port, int timeout) {
    try (Socket s = new Socket()) {
      s.connect(new InetSocketAddress(host, port), timeout);
    } catch (IOException e) {
      return null;
    }
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL("http", host, port, "/manifest.webmanifest").openConnection();
      c.setConnectTimeout(3000);
      c.setReadTimeout(6000);
      if (c.getResponseCode() != 200 || !"1".equals(c.getHeaderField("X-App-Origin"))) return null;
      ByteArrayOutputStream body = new ByteArrayOutputStream();
      byte[] buffer = new byte[4096];
      try (InputStream in = c.getInputStream()) {
        for (int n; (n = in.read(buffer)) >= 0 && body.size() < 100_000; ) body.write(buffer, 0, n);
      }
      String name = new JSONObject(body.toString("UTF-8")).optString("short_name", "كايروس");
      return new JSONObject().put("name", name).put("host", host).put("port", port);
    } catch (IOException | JSONException e) {
      return null;
    } finally {
      if (c != null) c.disconnect();
    }
  }
}
