export type VisionSource = "camera" | "screen";

/**
 * Grabs a single downscaled JPEG frame from the webcam or the screen, then releases the
 * capture immediately so the browser's "sharing" indicator never lingers.
 */
export async function capture_frame(source: VisionSource, edge = 1024): Promise<{ image: string; note: string }> {
  if (!navigator.mediaDevices) throw new Error("This browser can't capture camera or screen.");
  const stream =
    source === "screen"
      ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false })
      : await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The camera took too long to start.")), 8000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error("The capture source failed."));
      };
    });
    await video.play().catch(() => {});
    // let exposure / focus settle for a beat
    await new Promise((r) => setTimeout(r, source === "camera" ? 700 : 400));
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.min(1, edge / Math.max(vw, vh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas.");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/jpeg", 0.74);
    return {
      image,
      note: source === "camera" ? "A frame from their webcam, mirrored the way they see themselves." : `A screenshot of their screen (${vw}×${vh}).`,
    };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Sends one frame to the vision model in character and returns its reply. */
export async function ask_vision(
  image: string,
  question: string,
  name: string,
  signal?: AbortSignal,
): Promise<{ text: string }> {
  const res = await fetch("/api/vision", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ image, question, name }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok || !data.text) throw new Error(data.error || "The vision model didn't answer.");
  return { text: data.text };
}
