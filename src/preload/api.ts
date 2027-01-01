export interface DesktopBootStatus {
  state: "starting" | "ready" | "error";
  message: string;
}

export interface DesktopApi {
  getStatus: () => Promise<DesktopBootStatus>;
  retry: () => Promise<void>;
  onStatus: (callback: (status: DesktopBootStatus) => void) => () => void;
}
