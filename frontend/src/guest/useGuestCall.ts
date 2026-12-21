/**
 * 🔗 The guest's side of a video call (the /g page; docs/VIDEO_CALLS.md "Guest links").
 *
 * No account, no app: the link's token (from the fragment) → peek (whose call, does it still work) → a name →
 * camera / microphone → POST join (into the lobby: a guest credential, kept in this tab's sessionStorage only) →
 * the call room's socket with one-minute tickets bought with that credential. The room keeps the socket in the
 * lobby ("Waiting for <host> to let you in") until the host admits it; then a reduced `welcome`, TURN credentials
 * (only now), and one WebRTC link to the host — the same PeerLink, perfect-negotiation rules and signalling as
 * the app. Chat and this call's board (TextBoardSession) work as in the app; nothing else of the host's account.
 * A final state (declined / removed / expired / revoked / ended) shows its message, never a crash.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PEER_AWAY_GRACE_MS,
  guestStatusForClose,
  linkSignalAction,
  newInstanceId,
  shouldAdoptPeer,
  type CallChatMessage,
  type CallPeer,
  type GuestStatus,
  type PcState,
  type PeerMediaState,
  type ServerMessage,
} from '@shared/calls';
import { CallRoomSocket, type RoomStatus } from '../services/calls/room';
import { PeerLink, type SignalData } from '../services/calls/peer';
import { TextBoardSession } from '../services/calls/textBoard';
import { acquireMedia, type MediaProblem } from '../services/calls/mediaAccess';
import { GuestApiError, guestIceServers, guestMe, guestTicket, joinGuestCall, peekGuestCall, type GuestLobby } from '../api/guestCalls';

const LOBBY_KEY = 'guest-call-lobby';
/** Fresh TURN credentials this often while in the call (they live 30 min on the server). */
const GUEST_TURN_REFRESH_MS = 20 * 60_000;
const FALLBACK_ICE: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

export type GuestPhase = 'checking' | 'name' | 'devices' | 'joining' | 'lobby' | 'in_call' | 'left' | 'final';

export interface GuestRemote {
  peer: CallPeer;
  stream: MediaStream | null;
  connection: RTCPeerConnectionState | 'new';
  away: boolean;
}

function readLobby(): GuestLobby | null {
  try {
    const raw = sessionStorage.getItem(LOBBY_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as GuestLobby;
    return v && typeof v.credential === 'string' && v.expires_at > Date.now() ? v : null;
  } catch {
    return null;
  }
}

function keepLobby(lobby: GuestLobby | null): void {
  try {
    if (lobby) sessionStorage.setItem(LOBBY_KEY, JSON.stringify(lobby));
    else sessionStorage.removeItem(LOBBY_KEY);
  } catch {
    /* private mode: a reload means typing the name again */
  }
}

export function useGuestCall(token: string | null) {
  const stored = useRef(readLobby());
  const [phase, setPhase] = useState<GuestPhase>(() => (stored.current ? 'joining' : 'checking'));
  const [host, setHost] = useState<string>(stored.current?.host ?? '');
  const [finalStatus, setFinalStatus] = useState<GuestStatus | null>(null);
  const [lobbyStatus, setLobbyStatus] = useState<'waiting' | 'host_away'>('waiting');
  const [error, setError] = useState<string | null>(null);
  const [lobby, setLobby] = useState<GuestLobby | null>(stored.current);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [mediaProblem, setMediaProblem] = useState<MediaProblem | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [remote, setRemote] = useState<GuestRemote | null>(null);
  const [chat, setChat] = useState<CallChatMessage[]>([]);
  const [roomStatus, setRoomStatus] = useState<RoomStatus>('connecting');
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);

  const localRef = useRef<MediaStream | null>(null);
  const roomRef = useRef<CallRoomSocket | null>(null);
  const linkRef = useRef<PeerLink | null>(null);
  const remoteIdRef = useRef<string | null>(null);
  const remotePeerRef = useRef<CallPeer | null>(null);
  const retiredLinksRef = useRef<string[]>([]);
  const selfIdRef = useRef<string | null>(null);
  const iceRef = useRef<RTCIceServer[] | null>(null);
  const pendingSignals = useRef<Array<{ from: string; data: SignalData }>>([]);
  const awayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const instanceRef = useRef(newInstanceId());
  const stateRef = useRef<PeerMediaState>({ mic: true, cam: true, screen: false, recording: false });
  const textRef = useRef<TextBoardSession | null>(null);
  if (!textRef.current) textRef.current = new TextBoardSession(stored.current ? `guest:${stored.current.guest_id}` : 'guest:pending', (m) => roomRef.current?.send(m) ?? false);
  const finishedRef = useRef(false);

  // ---------------------------------------------------------------- 1. the link
  useEffect(() => {
    if (stored.current || !token) {
      if (!token && !stored.current) {
        setFinalStatus('invalid');
        setPhase('final');
      }
      return;
    }
    let alive = true;
    peekGuestCall(token)
      .then((r) => {
        if (!alive) return;
        setHost(r.host);
        setPhase('name');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof GuestApiError && err.reason) {
          setHost(err.host ?? '');
          setFinalStatus(err.reason);
          setPhase('final');
        } else setError(err instanceof Error ? err.message : 'Couldn’t open the link');
      });
    return () => {
      alive = false;
    };
  }, [token]);

  // ---------------------------------------------------------------- media
  const startMedia = useCallback(async () => {
    const res = await acquireMedia({ audio: true, video: true }, { facing: 'user' });
    localRef.current = res.stream;
    setLocalStream(res.stream);
    setMediaProblem(res.audioProblem ?? res.videoProblem);
    const a = res.stream?.getAudioTracks()[0];
    const v = res.stream?.getVideoTracks()[0];
    setMicOn(!!a);
    setCamOn(!!v);
    stateRef.current = { ...stateRef.current, mic: !!a, cam: !!v };
    return res;
  }, []);

  // ---------------------------------------------------------------- the link to the host
  const closeLink = useCallback(() => {
    if (awayTimer.current) clearTimeout(awayTimer.current);
    awayTimer.current = null;
    linkRef.current?.close();
    linkRef.current = null;
    remoteIdRef.current = null;
    remotePeerRef.current = null;
  }, []);

  const openLink = useCallback((peer: CallPeer, opts: { fresh?: string } = {}) => {
    if (!iceRef.current) return;
    const pcState = linkRef.current?.pc.connectionState as PcState | undefined;
    if (!opts.fresh && linkRef.current && shouldAdoptPeer(remotePeerRef.current, peer, pcState)) {
      if (awayTimer.current) clearTimeout(awayTimer.current);
      awayTimer.current = null;
      remoteIdRef.current = peer.client_id;
      remotePeerRef.current = peer;
      setRemote((r) => (r ? { ...r, peer, away: false } : r));
      linkRef.current.signallingChanged();
      linkRef.current.resume();
      return;
    }
    const old = linkRef.current;
    if (old?.remoteLink) retiredLinksRef.current = [...retiredLinksRef.current.slice(-20), old.remoteLink];
    closeLink();
    remoteIdRef.current = peer.client_id;
    remotePeerRef.current = peer;
    setRemote({ peer, stream: null, connection: 'new', away: false });
    let link: PeerLink | null = null;
    const mine = (r: GuestRemote | null): r is GuestRemote => !!r && !!link && linkRef.current === link;
    const local = localRef.current;
    link = new PeerLink({
      iceServers: iceRef.current,
      polite: (selfIdRef.current ?? '') < peer.client_id,
      audioTrack: local?.getAudioTracks()[0] ?? null,
      videoTrack: local?.getVideoTracks()[0] ?? null,
      sendSignal: (data: SignalData) => (remoteIdRef.current ? roomRef.current?.send({ type: 'signal', to: remoteIdRef.current, data }) ?? false : false),
      signallingOpen: () => !!roomRef.current?.isOpen && !!remoteIdRef.current,
      onRemoteStream: (stream) => setRemote((r) => (mine(r) ? { ...r, stream } : r)),
      onConnectionState: (connection) => setRemote((r) => (mine(r) ? { ...r, connection } : r)),
    });
    if (opts.fresh) link.remoteLink = opts.fresh;
    linkRef.current = link;
  }, [closeLink]);

  const handleSignal = useCallback((from: string, data: SignalData) => {
    if (remoteIdRef.current !== from) return;
    const action = linkSignalAction(linkRef.current?.remoteLink ?? null, retiredLinksRef.current, data.link);
    if (action === 'ignore') return;
    if (action === 'replace' && remotePeerRef.current && data.link) openLink(remotePeerRef.current, { fresh: data.link });
    void linkRef.current?.handleSignal(data);
  }, [openLink]);

  /** TURN (and STUN) — the server gives them only now, once the host let me in. */
  const ensureIce = useCallback(async (credential: string) => {
    if (iceRef.current) return;
    try {
      iceRef.current = (await guestIceServers(credential)).ice_servers;
    } catch {
      iceRef.current = FALLBACK_ICE;
    }
  }, []);

  // ---------------------------------------------------------------- the end
  const finish = useCallback((status: GuestStatus | 'left') => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    closeLink();
    roomRef.current?.close();
    roomRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    setLocalStream(null);
    setRemote(null);
    if (status === 'left') setPhase('left');
    else {
      setFinalStatus(status);
      setPhase('final');
      if (status !== 'ended') keepLobby(null);
    }
  }, [closeLink]);

  // ---------------------------------------------------------------- the room
  const connect = useCallback((lb: GuestLobby) => {
    finishedRef.current = false;
    const onMessage = (msg: ServerMessage) => {
      switch (msg.type) {
        case 'guest_status':
          setHost(msg.host);
          if (msg.status === 'waiting' || msg.status === 'host_away') {
            setLobbyStatus(msg.status);
            setPhase('lobby');
          } else finish(msg.status);
          return;
        case 'guest_invite':
          setInviteUrl(msg.url);
          return;
        case 'welcome': {
          selfIdRef.current = msg.client_id;
          setChat(msg.chat);
          textRef.current?.resetPeers(msg.peers);
          textRef.current?.welcome(msg);
          roomRef.current?.send({ type: 'state', state: stateRef.current });
          setPhase('in_call');
          const peer = msg.peers[0];
          void ensureIce(lb.credential).then(() => {
            if (peer) openLink(peer);
            const queued = pendingSignals.current.splice(0);
            for (const s of queued) handleSignal(s.from, s.data);
          });
          return;
        }
        case 'peer_joined':
          textRef.current?.setPeer(msg.peer.client_id, msg.peer.name, msg.peer.user_id);
          void ensureIce(lb.credential).then(() => openLink(msg.peer));
          return;
        case 'peer_left':
          textRef.current?.dropPeer(msg.client_id);
          if (remoteIdRef.current === msg.client_id) {
            remoteIdRef.current = null;
            setRemote((r) => (r ? { ...r, away: true } : r));
            if (awayTimer.current) clearTimeout(awayTimer.current);
            awayTimer.current = setTimeout(() => {
              closeLink();
              setRemote(null);
            }, PEER_AWAY_GRACE_MS);
          }
          return;
        case 'peer_state':
          setRemote((r) => (r && r.peer.client_id === msg.client_id ? { ...r, peer: { ...r.peer, state: msg.state } } : r));
          return;
        case 'signal':
          // The host's offer can beat my TURN credentials: kept until the link exists.
          if (!linkRef.current) {
            pendingSignals.current.push({ from: msg.from, data: msg.data as SignalData });
            return;
          }
          handleSignal(msg.from, msg.data as SignalData);
          return;
        case 'chat':
          setChat((c) => (c.some((m) => m.id === msg.message.id) ? c : [...c, msg.message]));
          return;
        case 'text':
          textRef.current?.applyRemote(msg.ops, msg.page);
          return;
        case 'pages':
          textRef.current?.setPages(msg.pages);
          return;
        case 'page_doc':
          textRef.current?.pageDoc(msg.page, msg.text, msg.text_cursors, msg.items);
          return;
        case 'page_items':
          textRef.current?.setItems(msg.page, msg.items);
          return;
        case 'page_view':
          textRef.current?.pageView(msg.client_id, msg.page);
          return;
        case 'page_preview':
          textRef.current?.pagePreview(msg.page, msg.preview, msg.chars, msg.updated_at);
          return;
        case 'page_deleted':
          textRef.current?.pageDeleted(msg.page, msg.fallback, msg.by);
          return;
        case 'text_cursor':
          textRef.current?.setCursor({ client_id: msg.client_id, user_id: msg.user_id, name: msg.name, sel: msg.sel, compose: msg.compose ?? null, page: msg.page });
          return;
        case 'error':
          textRef.current?.notify(msg.message);
          return;
        case 'ended':
          finish('ended');
          return;
        default:
          return;
      }
    };
    // The credential's user id: the board's typing site must be ours.
    if (textRef.current && !textRef.current.site.startsWith(`guest:${lb.guest_id}:`)) {
      textRef.current = new TextBoardSession(`guest:${lb.guest_id}`, (m) => roomRef.current?.send(m) ?? false);
    }
    const room = new CallRoomSocket(
      lb.call_id,
      {
        join: () => guestTicket(lb.credential),
        onMessage,
        onStatus: (s) => {
          setRoomStatus(s);
          linkRef.current?.signallingChanged();
        },
        onFatal: (message) => {
          // A refused ticket: the link ended / was turned off / the host turned me away.
          void guestMe(lb.credential)
            .then(() => {
              setError(message);
              finish('ended');
            })
            .catch((err: unknown) => finish(err instanceof GuestApiError && err.reason ? err.reason : 'invalid'));
        },
        onFinalClose: (code) => finish(guestStatusForClose(code) ?? 'ended'),
      },
      instanceRef.current,
    );
    roomRef.current = room;
    void room.connect();
  }, [ensureIce, finish, handleSignal, openLink, closeLink]);

  // A reload with a lobby in this tab: straight back (the camera is asked again).
  useEffect(() => {
    const lb = stored.current;
    if (!lb) return;
    stored.current = null;
    void startMedia().then(() => connect(lb));
  }, [connect, startMedia]);

  // ---------------------------------------------------------------- the steps
  const [name, setName] = useState('');
  const submitName = useCallback(() => {
    if (!name.trim()) return;
    setPhase('devices');
    void startMedia();
  }, [name, startMedia]);

  const join = useCallback(async () => {
    if (!token) return;
    setPhase('joining');
    setError(null);
    try {
      const lb = await joinGuestCall(token, name);
      keepLobby(lb);
      setLobby(lb);
      setHost(lb.host);
      connect(lb);
    } catch (err) {
      if (err instanceof GuestApiError && err.reason && err.status !== 400) {
        finish(err.reason);
        return;
      }
      setError(err instanceof Error ? err.message : 'Couldn’t join');
      setPhase('devices');
    }
  }, [token, name, connect, finish]);

  const leave = useCallback(() => finish('left'), [finish]);
  const rejoin = useCallback(async () => {
    if (!lobby) return;
    instanceRef.current = newInstanceId();
    setPhase('joining');
    await startMedia();
    connect(lobby);
  }, [lobby, connect, startMedia]);

  const toggleMic = useCallback(() => {
    const t = localRef.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMicOn(t.enabled);
    stateRef.current = { ...stateRef.current, mic: t.enabled };
    roomRef.current?.send({ type: 'state', state: stateRef.current });
  }, []);
  const toggleCam = useCallback(() => {
    const t = localRef.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCamOn(t.enabled);
    stateRef.current = { ...stateRef.current, cam: t.enabled };
    roomRef.current?.send({ type: 'state', state: stateRef.current });
  }, []);
  const sendChat = useCallback((text: string) => roomRef.current?.send({ type: 'chat', text }) ?? false, []);

  // TURN credentials live ≤ 30 min (the server's GUEST_TURN_TTL_S): fresh ones well before, for the next ICE restart.
  useEffect(() => {
    if (phase !== 'in_call' || !lobby) return;
    const t = setInterval(() => {
      guestIceServers(lobby.credential)
        .then((r) => {
          iceRef.current = r.ice_servers;
          linkRef.current?.setIceServers(r.ice_servers);
        })
        .catch(() => {
          /* not in the call right now / offline: the current ones stay */
        });
    }, GUEST_TURN_REFRESH_MS);
    return () => clearInterval(t);
  }, [phase, lobby]);

  // After the call ended: the host may still make an invite for a few minutes (it shows here).
  useEffect(() => {
    if (phase !== 'final' || finalStatus !== 'ended' || !lobby || inviteUrl) return;
    let n = 0;
    const tick = () => {
      n++;
      guestMe(lobby.credential)
        .then((me) => {
          if (me.invite_url) setInviteUrl(me.invite_url);
        })
        .catch(() => {
          n = 999;
        });
    };
    tick();
    const t = setInterval(() => (n > 40 ? clearInterval(t) : tick()), 15_000);
    return () => clearInterval(t);
  }, [phase, finalStatus, lobby, inviteUrl]);

  // Closing the tab: the room hears `leave` (and the beacon) at once.
  useEffect(() => {
    const onHide = () => roomRef.current?.close({ beacon: true });
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      closeLink();
      roomRef.current?.close();
      localRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [closeLink]);

  return {
    phase,
    host,
    finalStatus,
    lobbyStatus,
    error,
    name,
    setName,
    submitName,
    join,
    leave,
    rejoin,
    localStream,
    mediaProblem,
    retryMedia: startMedia,
    micOn,
    camOn,
    toggleMic,
    toggleCam,
    remote,
    chat,
    sendChat,
    roomStatus,
    inviteUrl,
    textBoard: textRef.current!,
    myUserId: lobby ? `guest:${lobby.guest_id}` : 'guest:pending',
  };
}
