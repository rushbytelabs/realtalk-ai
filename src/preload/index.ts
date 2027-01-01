import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { DesktopApi, DesktopBootStatus } from "./api";

const desktop: DesktopApi = {
  getStatus: () => ipcRenderer.invoke("desktop:get-status") as Promise<DesktopBootStatus>,
  retry: () => ipcRenderer.invoke("desktop:retry") as Promise<void>,
  onStatus: (callback) => {
    const listener = (_event: IpcRendererEvent, status: DesktopBootStatus) => callback(status);
    ipcRenderer.on("desktop:status", listener);
    return () => {
      ipcRenderer.removeListener("desktop:status", listener);
    };
  },
};

contextBridge.exposeInMainWorld("desktop", desktop);
