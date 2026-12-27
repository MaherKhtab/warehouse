// الخادم على الجهاز نفسه، فالتطبيق «متصل» دائماً ولو انقطع الإنترنت؛ والواجهة تقرأ navigator.onLine قبل كل حفظ.
// والتعرف على الكلام في محرك التطبيق يحتاج خدمة غير متاحة هنا: يُخفى بدل أن يفشل بعد الضغط.
const { contextBridge } = require("electron");

contextBridge.executeInMainWorld({
  func: () => {
    Object.defineProperty(Navigator.prototype, "onLine", { get: () => true });
    window.addEventListener("offline", (e) => e.stopImmediatePropagation(), true);
    delete window.webkitSpeechRecognition;
    delete window.SpeechRecognition;
  },
});
