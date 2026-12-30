import { useEffect, useRef } from "react";
import type { ServerMessage } from "../types";

/** Shows what a live event says. Returns false if it can not: what the event is about is then loaded again. */
export type ApplyEvent = (msg: ServerMessage) => boolean;

/** Lets the component that shows the data take live events (listen is from useLiveSession) */
export function useLiveEvents(listen: (apply: ApplyEvent) => () => void, apply: ApplyEvent) {
  const latest = useRef(apply);
  useEffect(() => {
    latest.current = apply;
  });
  useEffect(() => listen((msg) => latest.current(msg)), [listen]);
}
