/**
 * The list of chats (docs/CHAT.md "Chats tab — one list for people and Claude"): people first (a learner's
 * unread tutor chats on top), a thin divider, then the chats with Claude (`mergeInbox` + `inboxSections`,
 * shared/claude/inbox.ts). Compact one-line rows: avatar, name, time, unread — a Claude row adds ONE
 * context emoji (📇 Asked on card · 银行 → a popover with "Open card ›"). No previews, no filter chips, no
 * outlines (Jerome, Nov 2026: "compress things down").
 *
 * On a phone it is the Chats page (pages/ChatsPage.tsx, the Claude box under it); on a wide window it stays
 * beside the open chat (components/chats/ChatsShell.tsx, `desk`), whose row is marked.
 *
 * Offline: both lists come from the device (localStorage / Dexie).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { askedClaudeTodayLabel } from '@shared/claude/visibility';
import { chatPersonName, chatRelativeTime, type ChatListRow } from '@shared/chats/inbox';
import { claudeRowStatus, contextOpenLabel, filterInbox, inboxRowLabel, inboxRowName, inboxSections, mergeInbox, type InboxItem } from '@shared/claude/inbox';
import { headerChipFor } from '@shared/claude/contexts';
import { getMyRelationships } from '../../api/client';
import { getTutorDashboard, DASHBOARD_STALE_MS } from '../../api/tutorDashboard';
import { useAuth } from '../../contexts/AuthContext';
import { useNetwork } from '../../contexts/NetworkContext';
import { useChatList } from '../../hooks/useChatList';
import { useClaudeInbox } from '../../hooks/useClaudeInbox';
import { useNavRole } from '../nav/useNavRole';
import { track } from '../../services/analytics';
import { takeTap } from '../../services/takeLock';
import { CLAUDE_AI_USER_ID, getOtherUserInRelationship } from '../../types';
import type { LocalClaudeThread } from '../../services/claudeThreads';
import { PracticeSituationSheet } from '../claude/PracticeSituationSheet';
import { ChatIcon } from '../chat/icons';
import { ChatAvatar, ClaudeAvatar } from './ChatAvatar';
import './chat-avatar.css';
import './chat-list.css';

function localOffsetMinutes(): number {
  return -new Date().getTimezoneOffset();
}

type Item = InboxItem<ChatListRow, LocalClaudeThread>;

function UnreadBadge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="chats-unread" aria-label={`${n} unread`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

interface RowProps {
  item: Item;
  now: number;
  onOpen: (item: Item) => void;
  /** A student's row (the tutor's view): his chats with Claude she may read, written in today. */
  claudeToday?: number;
  /** This Claude row's context popover is open. */
  infoOpen?: boolean;
  onInfo?: (key: string | null) => void;
  /** This is the chat open beside the list (desktop). */
  active?: boolean;
}

/** The kind in words for screen readers (the section + the avatar show it on screen). */
function KindWord({ item }: { item: Item }) {
  return <span className="sr-only" data-testid="chats-row-kind">{`, ${inboxRowLabel(item.kind).text}`}</span>;
}

/** A chat with a person (a tutor / a student): opens THE chat with them. One line: avatar, name, time, unread. */
function PersonRow({ item, now, onOpen, claudeToday, active = false }: RowProps) {
  const row = item.human!;
  // The chat on screen is being read: no badge flashing up for a message he is looking at.
  const count = active ? 0 : row.unread;
  const unread = count > 0;
  return (
    <div className={`chats-row-wrap${item.pinned ? ' chats-row-pinned' : ''}`} role="listitem" data-testid="chats-item" data-kind={item.kind}>
      <Link
        to={`/connections/${row.relationship_id}/chat/${row.conversation_id}`}
        state={{ from: '/chats' }}
        className={`chats-row${unread ? ' chats-row-unread' : ''}${active ? ' chats-row-active' : ''}`}
        aria-current={active ? 'page' : undefined}
        data-testid="chats-row"
        onClick={(e) => {
          // Mid-take the tap stops the take instead of leaving it (services/takeLock.ts).
          if (takeTap() !== 'run') return e.preventDefault();
          onOpen(item);
        }}
      >
        <ChatAvatar person={row.other_user} />
        <span className="chats-row-title">
          <span className="chats-row-name">{inboxRowName(item)}</span>
          <KindWord item={item} />
        </span>
        <span className="chats-row-meta">
          <span className="chats-row-time">{chatRelativeTime(row.last_activity_at, now, localOffsetMinutes())}</span>
          <UnreadBadge n={count} />
        </span>
      </Link>
      {item.kind === 'student' && askedClaudeTodayLabel(claudeToday ?? 0) && (
        // "✦ Asked Claude 3× today" → his chats with Claude she may read (shared/claude/visibility.ts).
        <Link to={`/connections/${row.relationship_id}/claude-chats`} className="chats-row-claude-today" data-testid="chats-claude-today">
          {askedClaudeTodayLabel(claudeToday ?? 0)}
        </Link>
      )}
    </div>
  );
}

/** Where a Claude row's context leads (the card, the reader at that page, the lesson), with its action's words. */
function contextTarget(item: Item): { to: string; label: string } | null {
  const link = item.thread ? headerChipFor(item.thread.context)?.link ?? null : null;
  const label = contextOpenLabel(link?.kind);
  if (!link || !label) return null;
  const to =
    link.kind === 'card'
      ? `/cards/${encodeURIComponent(link.note_id)}`
      : link.kind === 'reader'
        ? `/readers/${encodeURIComponent(link.reader_id)}${link.page ? `?page=${link.page}` : ''}`
        : link.kind === 'exercise'
          ? `/lessons/${encodeURIComponent(link.lesson_id)}/play?from=claude`
          : null;
  return to ? { to, label } : null;
}

/**
 * A chat with Claude: ONE line — ✦, the title, ONE context emoji (📇 / 📖 / 🧩 / 🎭 / ✏️ …) and the time
 * (or "Writing…" / "Failed"). The emoji opens a small popover: the full text and, with a target,
 * "Open card ›".
 */
function ClaudeRow({ item, now, onOpen, infoOpen = false, onInfo, active = false }: RowProps) {
  const navigate = useNavigate();
  const thread = item.thread;
  // An old practice chat with no thread on this device yet: it opens the old chat screen.
  const to = thread
    ? `/chats/claude/${encodeURIComponent(thread.id)}`
    : `/connections/${item.human!.relationship_id}/chat/${item.human!.conversation_id}`;
  const target = item.badge ? contextTarget(item) : null;
  const status = thread ? claudeRowStatus(thread) : null;
  const unread = active ? 0 : item.unread;
  const open = () => {
    if (takeTap() !== 'run') return;
    onOpen(item);
    navigate(to, { state: { from: '/chats' } });
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  };
  return (
    <div className={`chats-row-wrap${infoOpen ? ' chats-row-info-open' : ''}`} role="listitem" data-testid="chats-item" data-kind="claude">
      <div
        className={`chats-row chats-row-claude${unread > 0 ? ' chats-row-unread' : ''}${active ? ' chats-row-active' : ''}`}
        aria-current={active ? 'page' : undefined}
        role="link"
        tabIndex={0}
        aria-label={`Claude: ${inboxRowName(item)}${item.badge ? ` (${item.badge.text})` : ''}`}
        data-testid="chats-claude-row"
        onClick={open}
        onKeyDown={onKey}
      >
        <ClaudeAvatar />
        <span className="chats-row-title">
          <span className="chats-row-name">{inboxRowName(item)}</span>
          {item.badge && (
            <button
              type="button"
              className="chats-context-emoji"
              data-testid="chats-context-chip"
              aria-label={`${item.badge.text} — more`}
              aria-expanded={infoOpen}
              title={item.badge.text}
              onClick={(e) => {
                e.stopPropagation();
                onInfo?.(infoOpen ? null : item.key);
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <span aria-hidden="true">{item.badge.icon}</span>
            </button>
          )}
        </span>
        <span className="chats-row-meta">
          {status ? (
            <span className={`chats-row-status${thread?.failed && !thread.pending ? ' chats-row-status-failed' : ''}`} title={status.text} aria-label={status.text} data-testid="chats-row-status">
              <span aria-hidden="true">{status.icon} {status.short}</span>
            </span>
          ) : (
            <span className="chats-row-time">{chatRelativeTime(item.activity_at, now, localOffsetMinutes())}</span>
          )}
          <UnreadBadge n={unread} />
        </span>
      </div>
      {infoOpen && item.badge && (
        <div className="chats-context-pop" role="dialog" aria-label={item.badge.text} data-testid="chats-context-pop">
          <span className="chats-context-pop-text">
            <span aria-hidden="true">{item.badge.icon}</span> {item.badge.text}
          </span>
          {target && (
            <button
              type="button"
              className="chats-context-pop-open"
              data-testid="chats-context-open"
              onClick={() => {
                onInfo?.(null);
                track('chats.context_info', { context_kind: thread?.context.kind ?? 'practice', action: 'open' });
                navigate(target.to, { state: { from: '/chats' } });
              }}
            >
              {target.label} ›
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function InboxRow(props: RowProps) {
  return props.item.kind === 'claude' ? <ClaudeRow {...props} /> : <PersonRow {...props} />;
}

/** The chat open beside the list, by its URL. */
export interface ActiveChat {
  conversationId?: string;
  relationshipId?: string;
  threadId?: string;
}

function isActive(item: Item, active: ActiveChat | undefined): boolean {
  if (!active) return false;
  if (item.thread) return !!active.threadId && (item.thread.id === active.threadId || item.thread.client_id === active.threadId);
  return !!item.human && (active.conversationId ? item.human.conversation_id === active.conversationId : item.human.relationship_id === active.relationshipId);
}

export function ChatList({ onNewClaude, desk = false, active }: {
  /** ✏️ → Claude: the box, ready to type. */
  onNewClaude: () => void;
  /** Beside the open chat: the empty state is the other pane's. */
  desk?: boolean;
  active?: ActiveChat;
}) {
  const { user } = useAuth();
  const { isOnline } = useNetwork();
  const navigate = useNavigate();
  const role = useNavRole();
  // The teacher's version of the list follows how the account uses the app, not whether it has a student.
  const teacher = role.teacherApp;
  const { rows, isLoading, error, markOpened } = useChatList({ live: true });
  const { threads } = useClaudeInbox(user?.id);
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  const [practising, setPractising] = useState(false);
  const [infoKey, setInfoKey] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const now = Date.now();

  const relationshipsQuery = useQuery({
    queryKey: ['nav-relationships'],
    queryFn: getMyRelationships,
    staleTime: 30_000,
    retry: false,
  });
  const people = useMemo(() => {
    const rels = relationshipsQuery.data;
    if (!rels || !user) return [];
    return [...rels.tutors, ...rels.students]
      .filter((r) => r.status === 'active')
      .map((r) => ({ relId: r.id, other: getOtherUserInRelationship(r, user.id), isTutor: rels.tutors.includes(r) }))
      .filter((p) => p.other.id !== CLAUDE_AI_USER_ID);
  }, [relationshipsQuery.data, user]);

  // The tutor's Students rows: "✦ Asked Claude 3× today" (the dashboard's numbers, cached 60 s).
  const dashboardQuery = useQuery({ queryKey: ['tutor-dashboard'], queryFn: getTutorDashboard, staleTime: DASHBOARD_STALE_MS, enabled: role.hasStudents, retry: false });
  const claudeTodayByRel = useMemo(
    () => new Map((dashboardQuery.data?.students ?? []).map((st) => [st.relationship_id, st.claude_today ?? 0] as const)),
    [dashboardQuery.data],
  );
  const humans = useMemo(() => rows ?? [], [rows]);
  const allItems = useMemo(() => mergeInbox(humans, threads ?? [], { pinUnreadTutors: !teacher }), [humans, threads, teacher]);
  const shown = useMemo(() => filterInbox(allItems, query), [allItems, query]);
  const sections = useMemo(() => inboxSections(shown), [shown]);

  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPicking(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking]);

  // The context popover: Escape / a tap anywhere else closes it.
  useEffect(() => {
    if (!infoKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoKey(null);
    };
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.chats-context-pop, .chats-context-emoji')) return;
      setInfoKey(null);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [infoKey]);

  // Analytics: chat.inbox_open once, when the list first has rows (cached or fetched).
  const inboxTracked = useRef(false);
  useEffect(() => {
    if (rows === null || threads === null || inboxTracked.current) return;
    inboxTracked.current = true;
    track('chat.inbox_open', { conversations: allItems.length, unread: allItems.filter((r) => r.unread > 0).length });
  }, [rows, threads, allItems]);

  const onOpen = (item: Item) => {
    track('chats.open', { kind: item.kind });
    if (item.human) markOpened(item.human.conversation_id);
  };

  const onInfo = (key: string | null) => {
    setInfoKey(key);
    if (!key) return;
    const item = allItems.find((i) => i.key === key);
    track('chats.context_info', { context_kind: item?.thread?.context.kind ?? 'practice', action: 'show' });
  };

  // Beside the chat: Ctrl / ⌘ K goes to the search from anywhere; ↑ / ↓ walk the rows.
  useEffect(() => {
    if (!desk) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [desk]);
  const onArrow = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('.chats-row')];
    const i = all.findIndex((r) => r.contains(document.activeElement));
    const next = all[i + (e.key === 'ArrowDown' ? 1 : -1)] ?? (i === 0 && e.key === 'ArrowUp' ? searchRef.current : null);
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  const newClaudeChat = () => {
    setPicking(false);
    onNewClaude();
  };

  const nothing = rows !== null && threads !== null && allItems.length === 0;
  const noPeople = relationshipsQuery.isSuccess && people.length === 0;
  const row = (item: Item) => (
    <InboxRow
      key={item.key}
      item={item}
      now={now}
      onOpen={onOpen}
      claudeToday={item.human ? claudeTodayByRel.get(item.human.relationship_id) : undefined}
      infoOpen={infoKey === item.key}
      onInfo={onInfo}
      active={isActive(item, active)}
    />
  );

  return (
    <>
      <div className="chats-top" onKeyDown={onArrow}>
        <div className="chats-header">
          <h1>Chats</h1>
          <button type="button" className="chats-new" onClick={() => setPicking(true)} aria-label="New chat" title="New chat">
            <ChatIcon name="compose" />
          </button>
        </div>

        {allItems.length > 0 && (
          <input
            ref={searchRef}
            type="search"
            className="chats-search"
            placeholder={desk ? 'Search  (Ctrl K)' : 'Search'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search chats"
          />
        )}

        {isLoading && allItems.length === 0 && <p className="chats-muted">Loading chats…</p>}
        {!rows && error && (
          <p className="chats-muted">
            {isOnline ? `Couldn't load your chats with people: ${error.message}` : "You're offline — your chats with people will show once you're back online."}
          </p>
        )}

        {nothing && !desk && (
          <div className="chats-empty" data-testid="chats-empty">
            <div className="chats-empty-icon" aria-hidden="true">✦</div>
            <p>Ask Claude anything in the box below — in Chinese or English.</p>
            {noPeople && (
              <p className="chats-muted">
                No chats with people yet — <Link to="/connections">connect with a tutor or student</Link>.
              </p>
            )}
          </div>
        )}

        {allItems.length > 0 && shown.length === 0 && (
          <p className="chats-muted">{query.trim() ? `No chats match “${query.trim()}”.` : 'Nothing here yet.'}</p>
        )}

        {sections.people.length > 0 && (
          <div className="chats-list" role="list" aria-label={teacher && sections.people.every((i) => i.kind === 'student') ? 'Students' : 'People'} data-testid="chats-people">
            {sections.people.map(row)}
          </div>
        )}
        {sections.people.length > 0 && sections.claude.length > 0 && <hr className="chats-divider" data-testid="chats-divider" />}
        {sections.claude.length > 0 && (
          <div className="chats-list" role="list" aria-label="Chats with Claude" data-testid="chats-claude">
            {sections.claude.map(row)}
          </div>
        )}
      </div>
      {picking && (
        <div className="chats-sheet-backdrop" onClick={() => setPicking(false)}>
          <div className="chats-sheet" role="dialog" aria-label="New chat with" onClick={(e) => e.stopPropagation()}>
            <h2>New chat with…</h2>
            <button type="button" className="chats-sheet-person" onClick={newClaudeChat} data-testid="chats-new-claude">
              <ClaudeAvatar size={40} />
              <span>
                <strong>✦ Claude</strong>
                <span className="chats-muted"> · ask anything</span>
              </span>
            </button>
            <button
              type="button"
              className="chats-sheet-person"
              onClick={() => {
                setPicking(false);
                setPractising(true);
              }}
              data-testid="chats-new-practice"
            >
              <span className="chats-avatar chats-avatar-claude" style={{ width: 40, height: 40, fontSize: 18 }} aria-hidden="true">
                🎭
              </span>
              <span>
                <strong>🎭 Practice a situation…</strong>
                <span className="chats-muted"> · a role-play with Claude</span>
              </span>
            </button>
            {people.map((p) => (
              <button
                key={p.relId}
                type="button"
                className="chats-sheet-person"
                onClick={() => {
                  setPicking(false);
                  navigate(`/connections/${p.relId}/chat`, { state: { from: '/chats' } });
                }}
              >
                <ChatAvatar person={p.other} size={40} />
                <span>
                  <strong>{chatPersonName(p.other)}</strong>
                  <span className="chats-muted"> · {p.isTutor ? '🧑‍🏫 your tutor' : '🎓 your student'}</span>
                </span>
              </button>
            ))}
            {noPeople && (
              <Link to="/connections" className="chats-sheet-link">Connect with a tutor or student →</Link>
            )}
            <button type="button" className="btn btn-secondary chats-sheet-cancel" onClick={() => setPicking(false)}>Cancel</button>
          </div>
        </div>
      )}
      {practising && <PracticeSituationSheet source="chats" onClose={() => setPractising(false)} />}
    </>
  );
}
