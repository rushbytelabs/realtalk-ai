// On-device language model. Runs off the main thread; nothing leaves the browser.
import { pipeline, TextStreamer, InterruptableStoppingCriteria } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5";

const MODEL = "HuggingFaceTB/SmolLM2-360M-Instruct";
let generator = null;
const stopper = new InterruptableStoppingCriteria();

async function load() {
  if (generator) return generator;
  const files = {};
  const progress_callback = (p) => {
    if (p.status !== "progress") return;
    files[p.file] = p.progress;
    if (p.file.endsWith(".onnx")) self.postMessage({ type: "progress", value: p.progress });
  };
  const webgpu = !!(self.navigator.gpu && (await self.navigator.gpu.requestAdapter().catch(() => null)));
  generator = pipeline("text-generation", MODEL, { dtype: "q4", device: webgpu ? "webgpu" : "wasm", progress_callback });
  generator.catch(() => (generator = null));
  return generator;
}

let queue = Promise.resolve();
self.onmessage = (e) => {
  const { type, id, messages } = e.data;
  if (type === "abort") return stopper.interrupt();
  queue = queue.then(async () => {
    try {
      const gen = await load();
      stopper.reset();
      const streamer = new TextStreamer(gen.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (text) => self.postMessage({ type: "delta", id, text }),
      });
      await gen(messages, { max_new_tokens: 220, do_sample: false, repetition_penalty: 1.1, streamer, stopping_criteria: stopper });
      self.postMessage({ type: "done", id });
    } catch (err) {
      self.postMessage({ type: "error", id, message: String(err?.message || err) });
    }
  });
};
