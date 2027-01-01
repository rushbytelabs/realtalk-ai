import type { DesktopBootStatus } from "../../preload/api";
import iconUrl from "./assets/icon.png";

const root = document.getElementById("splash") as HTMLElement;
const statusEl = document.getElementById("status") as HTMLParagraphElement;
const retryEl = document.getElementById("retry") as HTMLButtonElement;
const logoEl = document.getElementById("logo") as HTMLImageElement;
logoEl.src = iconUrl;

const FALLBACK: Record<DesktopBootStatus["state"], string> = {
  starting: "Waking Ava…",
  ready: "Ready",
  error: "Something went wrong.",
};

function render(status: DesktopBootStatus): void {
  root.dataset.state = status.state;
  root.setAttribute("aria-busy", String(status.state === "starting"));
  statusEl.textContent = status.message || FALLBACK[status.state];
  retryEl.hidden = status.state !== "error";
  if (status.state !== "error") retryEl.disabled = false;
}

window.desktop.onStatus(render);
void window.desktop.getStatus().then(render).catch(() => undefined);

retryEl.addEventListener("click", () => {
  retryEl.disabled = true;
  root.dataset.state = "starting";
  root.setAttribute("aria-busy", "true");
  statusEl.textContent = "Waking Ava…";
  void window.desktop.retry().finally(() => {
    retryEl.disabled = false;
  });
});
