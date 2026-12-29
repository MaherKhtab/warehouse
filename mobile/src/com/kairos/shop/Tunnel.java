package com.kairos.shop;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * ممر من عنوان محلي على الهاتف (localhost) إلى جهاز المحل. سببه أن المتصفح لا يعطي الكاميرا لصفحة http
 * إلا إن كانت من الجهاز نفسه؛ ومعه يبقى تسجيل الدخول محفوظاً ولو تغيّر عنوان جهاز المحل على الشبكة.
 */
final class Tunnel {
  static final int PORT = 47390;
  private final ExecutorService pool = Executors.newCachedThreadPool();
  private volatile String host;
  private volatile int port;
  private ServerSocket server;

  synchronized void open(String host, int port) throws IOException {
    this.host = host;
    this.port = port;
    if (server != null && !server.isClosed()) return;
    ServerSocket opened = new ServerSocket(PORT, 100, InetAddress.getByName("127.0.0.1"));
    server = opened;
    pool.execute(() -> {
      while (!opened.isClosed()) {
        try {
          Socket page = opened.accept();
          pool.execute(() -> join(page));
        } catch (IOException e) {
          return;
        }
      }
    });
  }

  synchronized void close() {
    quiet(server);
    pool.shutdownNow();
  }

  private void join(Socket page) {
    Socket shop = new Socket();
    try {
      shop.connect(new InetSocketAddress(host, port), 5000);
      shop.setTcpNoDelay(true);
      page.setTcpNoDelay(true);
      pool.execute(() -> copy(shop, page));
      copy(page, shop);
    } catch (IOException | RuntimeException e) {
      quiet(page);
      quiet(shop);
    }
  }

  private static void copy(Socket from, Socket to) {
    byte[] buffer = new byte[32 * 1024];
    try {
      InputStream in = from.getInputStream();
      OutputStream out = to.getOutputStream();
      for (int n; (n = in.read(buffer)) >= 0; ) {
        out.write(buffer, 0, n);
        out.flush();
      }
    } catch (IOException ignored) {
      // انقطع أحد الطرفين: يُغلق الآخر معه
    } finally {
      quiet(from);
      quiet(to);
    }
  }

  private static void quiet(java.io.Closeable c) {
    try {
      if (c != null) c.close();
    } catch (IOException ignored) {
    }
  }
}
