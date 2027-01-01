// On-device speech recognition, used when the browser and server offer none.
import { pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5";

let asr = null;

self.onmessage = async (e) => {
  const { id, audio, language } = e.data;
  try {
    const english = language.startsWith("en");
    asr ??= pipeline("automatic-speech-recognition", english ? "onnx-community/whisper-tiny.en" : "onnx-community/whisper-tiny", {
      dtype: "q8",
      progress_callback: (p) => p.status === "progress" && p.file.endsWith(".onnx") && self.postMessage({ type: "progress", value: p.progress }),
    });
    const run = await asr;
    const out = await run(audio, english ? {} : { language: language.slice(0, 2), task: "transcribe" });
    self.postMessage({ type: "done", id, text: String(out.text || "").replace(/\[[^\]]*\]|\([^)]*\)/g, "").trim() });
  } catch (err) {
    asr = null;
    self.postMessage({ type: "error", id, message: String(err?.message || err) });
  }
};
