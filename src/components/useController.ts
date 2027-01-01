"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Controller, INITIAL_STATE, type State } from "@/engine/conversation/Controller";

export function useController() {
  const [controller] = useState(() => new Controller());
  useEffect(() => controller.mount(), [controller]);
  return controller;
}

/** Subscribe to one slice; the component re-renders only when that slice changes. */
export function useSlice<T>(controller: Controller, select: (s: State) => T): T {
  return useSyncExternalStore(
    controller.subscribe,
    () => select(controller.state),
    () => select(INITIAL_STATE),
  );
}
