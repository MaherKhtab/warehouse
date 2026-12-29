// الخادم على الجهاز نفسه، فالتطبيق «متصل» دائماً ولو انقطع الإنترنت؛ والواجهة تقرأ navigator.onLine قبل كل حفظ.
// والتعرف على الكلام في محرك التطبيق يحتاج خدمة غير متاحة هنا: نستبدله بوصلة إلى Chrome المثبّت على الجهاز (voice.cjs).
const { contextBridge, ipcRenderer } = require("electron");

const voice = {
  send: (type, id, lang) => ipcRenderer.send("voice", { type, id, lang }),
  listen: (fn) => void ipcRenderer.on("voice", (_e, m) => fn(m)),
};

contextBridge.executeInMainWorld({
  args: [voice],
  func: (bridge) => {
    Object.defineProperty(Navigator.prototype, "onLine", { get: () => true });
    window.addEventListener("offline", (e) => e.stopImmediatePropagation(), true);
    delete window.webkitSpeechRecognition;
    // الواجهة القياسية نفسها، فلا تعرف الصفحات فرقاً (src/lib/voice/recognizer.ts)
    let next = Date.now();
    let current = null;
    bridge.listen((m) => {
      const r = current;
      if (!r || m.id !== r.id) return;
      if (m.type === "start") r.onstart?.();
      else if (m.type === "speechstart") r.onspeechstart?.();
      else if (m.type === "error") r.onerror?.({ error: m.error });
      else if (m.type === "end") r.onend?.();
      else if (m.type === "result") r.onresult?.({ results: m.results.map((x) => Object.assign([...x.alternatives], { isFinal: x.isFinal })) });
    });
    window.SpeechRecognition = class {
      static viaBrowser = true;
      lang = "ar-SY";
      onstart = null;
      onspeechstart = null;
      onresult = null;
      onerror = null;
      onend = null;
      start() {
        this.id = ++next;
        current = this;
        bridge.send("start", this.id, this.lang);
      }
      stop() {
        bridge.send("stop", this.id);
      }
      abort() {
        if (current === this) current = null;
        bridge.send("abort", this.id);
      }
    };
  },
});
