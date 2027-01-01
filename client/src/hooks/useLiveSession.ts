import { useCallback, useEffect, useRef, useState } from "react";
import { formatNow, nowMs } from "../dates";
import { notifyGroupEvent, notifyInvited } from "../notify";
import type { Envelope, ServerMessage } from "../types";
import type { ApplyEvent } from "./useLiveEvents";
import { useReload } from "./useReload";

/** The server closes the socket with these when the token is missing, expired or revoked */
const AUTH_FAILURES = [4401, 4402, 4403];
const MAX_RETRY_DELAY_MS = 10_000;

interface Options {
  username: string;
  /** The server does not accept the token (any more): the user has to log in again */
  onAuthFailed: () => void;
}

/**
 * The WebSocket: connects when there is a token and reconnects if the connection drops
 * (a restarting server, a bad network).
 *
 * Subscriptions are managed here. The group that is open is always subscribed to, and so are
 * the groups the user wants notifications for (the bell). Every confirmed subscription loads the group again
 * if it is the open one, so the page has the current state. The same goes after a reconnect. An event is shown
 * directly by the components that listen (see useLiveEvents), or else what it is about is loaded again.
 */
export function useLiveSession(token: string | null, options: Options) {
  const [connected, setConnected] = useState(false);
  const [hasConnected, setHasConnected] = useState(false); // since the token was set
  const [isAdmin, setIsAdmin] = useState(false); // from the server, on every connect
  const [attempt, setAttempt] = useState(0);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [notifyIds, setNotifyIds] = useState<string[]>([]);
  const { reloadApp, reloadGroup, isLoading } = useReload();
  const listeners = useRef(new Set<ApplyEvent>());
  const socket = useRef<WebSocket | null>(null);
  const authed = useRef(false); // the server has accepted the token on this connection
  const sent = useRef(new Set<string>()); // subscriptions made on this connection
  const openGroupId = useRef<string | null>(null);
  const notifyRef = useRef(new Set<string>()); // the same as notifyIds, readable from the socket handlers
  const retries = useRef(0);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const addLog = useCallback((line: string) => {
    setLog((l) => [`${formatNow()} ${line}`, ...l].slice(0, 100));
  }, []);

  const send = useCallback(
    <P extends object>(type: string, payload: P) => {
      const ws = socket.current;
      if (ws?.readyState !== WebSocket.OPEN) return;
      const msg: Envelope<P> = { type, id: crypto.randomUUID(), replyTo: null, payload };
      ws.send(JSON.stringify(msg));
      addLog(`→ ${type}`); // the payload is not logged: it may contain the token
    },
    [addLog],
  );

  useEffect(() => {
    if (!connected) return;
    const timer = setInterval(() => send("ping", {}), 5 * 60_000);
    return () => clearInterval(timer);
  }, [connected, send]);

  /** Make the server's subscriptions match what we want: the open group and the groups with notifications */
  const sync = useCallback(() => {
    if (!authed.current) return; // auth.ok runs this
    const want = new Set(notifyRef.current);
    if (openGroupId.current) want.add(openGroupId.current);
    for (const groupId of want) {
      if (!sent.current.has(groupId)) {
        sent.current.add(groupId);
        send("group.subscribe", { groupId });
      }
    }
    for (const groupId of [...sent.current]) {
      if (!want.has(groupId)) {
        sent.current.delete(groupId);
        send("group.unsubscribe", { groupId });
      }
    }
  }, [send]);

  /** Show these groups as having the bell on. The server keeps the truth, see notify.changed and auth.ok. */
  const setNotify = useCallback(
      (ids: string[]) => {
        notifyRef.current = new Set(ids);
        setNotifyIds(ids);
        sync();
      },
      [sync],
  );

  /** Notify if the bell is on, unless it was the user's own change (the server says who made it) */
  const wantsNotification = (groupId: string, actor: string | null) =>
    notifyRef.current.has(groupId) && actor !== latest.current.username;

  /** True if a component could show the event as it is, so that nothing has to be loaded */
  const applied = (msg: ServerMessage) => !isLoading() && [...listeners.current].some((apply) => apply(msg));

  function handle(msg: ServerMessage) {
    switch (msg.type) {
      case "auth.ok":
      case "session.renewed":
      case "pong":
        setDeadline(nowMs() + msg.payload.expiresIn * 1000);
        if (msg.type === "auth.ok") {
          if (retries.current > 0) void reloadApp(); // what happened while disconnected was missed
          retries.current = 0;
          authed.current = true;
          setIsAdmin(msg.payload.isAdmin);
          setNotify(msg.payload.notifyGroupIds);
          sent.current.clear();
          setConnected(true);
          setHasConnected(true);
          sync();
        }
        break;
      case "group.subscribe.ok":
        void reloadGroup(msg.payload.groupId); // subscribed first, then fetch: nothing can fall in between
        break;
      case "group.deleted": {
        const { groupId } = msg.payload;
        sent.current.delete(groupId);
        if (!applied(msg)) void reloadApp();
        if (wantsNotification(groupId, msg.payload.actor)) void notifyGroupEvent(msg).then(addLog);
        setNotify([...notifyRef.current].filter((id) => id !== groupId));
        break;
      }
      case "group.created": // by the user, perhaps in another window, so there is nothing to notify about
        if (!applied(msg)) void reloadApp();
        break;
      case "group.left": {
        const { groupId } = msg.payload;
        if (!applied(msg)) void reloadApp();
        setNotify([...notifyRef.current].filter((id) => id !== groupId));
        break;
      }
      case "group.updated": // renamed: the group list shows the new name
        if (!applied(msg)) void reloadApp();
        if (wantsNotification(msg.payload.groupId, msg.payload.actor)) void notifyGroupEvent(msg).then(addLog);
        break;
      case "group.task.created":
      case "group.task.updated":
      case "group.task.deleted":
      case "group.series.created":
      case "group.series.updated":
      case "group.series.deleted":
        if (!applied(msg)) void reloadGroup(msg.payload.groupId);
        if (wantsNotification(msg.payload.groupId, msg.payload.actor)) void notifyGroupEvent(msg).then(addLog);
        break;
      case "group.invited":
        if (!applied(msg)) void reloadApp(); // the new group appears in the sidebar
        void notifyInvited(msg).then(addLog);
        break;
      case "notify.changed": {
        // Another device (or this one) turned the bell on or off. It is the same message for all of them.
        const { groupId, on } = msg.payload;
        const rest = [...notifyRef.current].filter((id) => id !== groupId);
        setNotify(on ? [...rest, groupId] : rest);
        break;
      }
      case "error":
        addLog(`fel från servern: ${msg.payload.code}`);
        break;
    }
  }

  // The connection. Runs again for a new token, or for a new attempt after a drop.
  useEffect(() => {
    if (!token) return;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    // VITE_WS_URL is set when the server has another address than the page (see netlify.toml)
    const ws = new WebSocket(import.meta.env.VITE_WS_URL || `${scheme}://${location.host}/ws/`);
    socket.current = ws;
    ws.onopen = () => send("auth", { token });
    ws.onmessage = (e: MessageEvent<string>) => {
      addLog(`← ${e.data}`);
      handle(JSON.parse(e.data) as ServerMessage);
    };
    ws.onclose = (e) => {
      addLog(`stängd (kod ${e.code})`);
      socket.current = null;
      authed.current = false;
      sent.current.clear();
      setConnected(false);
      setDeadline(null);
      if (AUTH_FAILURES.includes(e.code)) {
        latest.current.onAuthFailed();
        return;
      }
      const delay = Math.min(1000 * 2 ** retries.current, MAX_RETRY_DELAY_MS);
      retries.current += 1;
      retryTimer = setTimeout(() => setAttempt((n) => n + 1), delay);
    };
    return () => {
      clearTimeout(retryTimer);
      ws.onclose = null;
      ws.close();
      socket.current = null;
      authed.current = false;
      sent.current.clear();
      setConnected(false);
    };
  }, [token, attempt]);

  // Logging out forgets everything about the session
  useEffect(() => {
    if (token) return;
    retries.current = 0;
    setHasConnected(false);
    setIsAdmin(false);
    setDeadline(null);
  }, [token]);

  return {
    connected,
    hasConnected,
    isAdmin,
    deadline,
    log,
    addLog,
    notifyIds,
    ping: () => send("ping", {}),
    /** Offers every event to apply, until the returned function is called. Use it through useLiveEvents. */
    listen: useCallback((apply: ApplyEvent) => {
      listeners.current.add(apply);
      return () => void listeners.current.delete(apply);
    }, []),
    /** The group on screen, or null when there is none. It is subscribed to for as long as it is open. */
    openGroup: useCallback(
      (groupId: string | null) => {
        openGroupId.current = groupId;
        sync();
      },
      [sync],
    ),
    /** Turn notifications for a group on or off. Getting the permission to show them is up to the caller. */
    setGroupNotify(groupId: string, on: boolean) {
      send("notify.set", { groupId, on });
    },
    /** The user left or deleted the group */
    forgetGroup(groupId: string) {
      setNotify([...notifyRef.current].filter((id) => id !== groupId));
    },
  };
}
