import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MenuActionId, MenuItem } from '@shared/chats/messageMenu';
import { ChatIcon, type ChatIconName } from './icons';
import './message-sheet.css';

export type MenuAnchor = { x: number; y: number } | null;

interface MessageMenuProps {
  /** Who wrote it + a line of it, at the top of the sheet. */
  senderName: string;
  preview: string;
  items: MenuItem[];
  reactions: boolean;
  isOnline: boolean;
  /** Right-click / hover ⋯ position: a popover there. Null (long-press) = a sheet on phones. */
  anchor: MenuAnchor;
  quickEmojis: string[];
  recentEmojis: string[];
  allEmojis: string[];
  /** Start with the full emoji grid open (the hover 😊 button). */
  emojiFirst?: boolean;
  onAction: (id: MenuActionId) => void;
  onReact: (emoji: string) => void;
  onClose: () => void;
}

/** The actions' icons (the shared menu's emoji stay for the Lab app and for an id this build doesn't know). */
const ICONS: Partial<Record<MenuActionId, ChatIconName>> = {
  say_better: 'sparkle',
  open_coach: 'coach',
  reply: 'reply',
  copy: 'copy',
  forward: 'forward',
  translate: 'translate',
  explain: 'search',
  save_card: 'cardPlus',
  select_cards: 'cards',
  check: 'check',
  view_corrections: 'edit',
  correct: 'edit',
  remove_correction: 'eraser',
  correction_card: 'cardPlus',
  play: 'speaker',
  discuss: 'chat',
  pin: 'pin',
  unpin: 'pin',
  info: 'info',
  edit: 'edit',
  delete: 'trash',
  select: 'select',
};

/** The hairlines: what to do with the message · its Chinese · keeping it. The order is the shared menu's. */
function sectionOf(id: MenuActionId, after?: MenuActionId): string {
  // "Open in Coach" sits with "How to say it better" when it follows it, else with the Chinese tools.
  if (id === 'say_better' || (id === 'open_coach' && after === 'say_better')) return 'better';
  if (id === 'reply' || id === 'copy' || id === 'forward') return 'message';
  if (id === 'pin' || id === 'unpin' || id === 'info' || id === 'edit' || id === 'delete' || id === 'select') return 'keep';
  return 'chinese';
}

const WIDE_QUERY = '(min-width: 640px)';
const POPOVER_WIDTH = 300;

/**
 * The message menu (docs/CHAT.md "Round 2"): the reaction bar on top, then the
 * actions `messageMenu` decides on. A bottom sheet on phones (long-press); a
 * popover at the pointer on wide screens (right-click, the hover ⋯ / 😊).
 * Actions needing the network are disabled offline with "Needs internet".
 */
export function MessageMenu({
  senderName,
  preview,
  items,
  reactions,
  isOnline,
  anchor,
  quickEmojis,
  recentEmojis,
  allEmojis,
  emojiFirst = false,
  onAction,
  onReact,
  onClose,
}: MessageMenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [showAllEmojis, setShowAllEmojis] = useState(emojiFirst);
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const isPopover = wide && !!anchor;

  useEffect(() => {
    const mq = window.matchMedia(WIDE_QUERY);
    const onChange = () => setWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useLayoutEffect(() => {
    if (!isPopover || !anchor || !panelRef.current) {
      setPos(null);
      return;
    }
    const h = panelRef.current.offsetHeight;
    const m = 8;
    let top = anchor.y;
    if (top + h > window.innerHeight - m) top = Math.max(m, window.innerHeight - m - h);
    let left = anchor.x;
    if (left + POPOVER_WIDTH > window.innerWidth - m) left = Math.max(m, anchor.x - POPOVER_WIDTH);
    setPos({ top, left });
  }, [isPopover, anchor, showAllEmojis, items.length]);

  // Focus goes into the menu (once it is placed: it is invisible until then) and back to where it was; ↑ / ↓ move through it.
  const placed = !isPopover || !!pos;
  const before = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!placed || before.current) return;
    before.current = (document.activeElement as HTMLElement | null) ?? document.body;
    const first = anchor ? '.msg-sheet-action:not([disabled])' : 'button:not([disabled])';
    panelRef.current?.querySelector<HTMLElement>(first)?.focus({ preventScroll: true });
  }, [placed, anchor]);
  useEffect(() => () => {
    const at = document.activeElement;
    if (before.current?.isConnected && (!at || at === document.body)) before.current.focus({ preventScroll: true });
  }, []);
  const onArrow = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = [...(panelRef.current?.querySelectorAll<HTMLElement>('.msg-sheet-action:not([disabled])') ?? [])];
    if (buttons.length === 0) return;
    e.preventDefault();
    const i = buttons.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? i + 1 : i < 0 ? buttons.length - 1 : i - 1;
    buttons[(next + buttons.length) % buttons.length].focus();
  };

  const short = preview.length > 90 ? preview.slice(0, 90) + '…' : preview;

  return (
    <div
      className={`msg-sheet-overlay${isPopover ? ' popover' : ''}`}
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`msg-sheet msg-menu ${isPopover ? 'popover' : ''}`}
        style={isPopover ? { top: pos?.top ?? anchor!.y, left: pos?.left ?? anchor!.x, width: POPOVER_WIDTH, visibility: pos ? 'visible' : 'hidden' } : undefined}
        role="dialog"
        aria-label="Message actions"
        data-testid="message-menu"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onArrow}
      >
        {!isPopover && <div className="msg-sheet-handle" aria-hidden="true" />}
        {!isPopover && (
          <div className="msg-sheet-preview">
            <span className="msg-sheet-preview-name">{senderName}</span>
            {short && <span className="msg-sheet-preview-text">{short}</span>}
          </div>
        )}

        {reactions && (
          <div className="msg-menu-reactions" data-testid="message-menu-reactions">
            {quickEmojis.map((emoji) => (
              <button key={emoji} type="button" className="msg-sheet-emoji" onClick={() => onReact(emoji)} disabled={!isOnline} aria-label={`React ${emoji}`}>
                {emoji}
              </button>
            ))}
            <button
              type="button"
              className="msg-sheet-emoji msg-sheet-emoji-more"
              onClick={() => setShowAllEmojis((v) => !v)}
              disabled={!isOnline}
              aria-label={showAllEmojis ? 'Fewer emojis' : 'More emojis'}
              aria-expanded={showAllEmojis}
            >
              {showAllEmojis ? '−' : '+'}
            </button>
          </div>
        )}
        {reactions && !isOnline && <div className="msg-sheet-hint">Reactions need internet</div>}
        {reactions && showAllEmojis && (
          <div className="msg-sheet-emoji-grid-wrap">
            {recentEmojis.length > 0 && (
              <>
                <div className="emoji-picker-section-label">Recent</div>
                <div className="msg-sheet-emoji-grid">
                  {recentEmojis.map((emoji) => (
                    <button key={`r-${emoji}`} type="button" className="msg-sheet-emoji" onClick={() => onReact(emoji)}>
                      {emoji}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="emoji-picker-section-label">All</div>
            <div className="msg-sheet-emoji-grid">
              {allEmojis.map((emoji) => (
                <button key={emoji} type="button" className="msg-sheet-emoji" onClick={() => onReact(emoji)}>
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="msg-sheet-actions">
          {items.map((item, i) => {
            const blocked = item.needsInternet && !isOnline;
            const icon = ICONS[item.id];
            const separated = i > 0 && sectionOf(items[i - 1].id, items[i - 2]?.id) !== sectionOf(item.id, items[i - 1].id);
            return (
              <Fragment key={item.id}>
              {separated && <div className="msg-sheet-separator" aria-hidden="true" />}
              <button
                type="button"
                className={`msg-sheet-action${item.danger ? ' danger' : ''}${item.active ? ' active' : ''}${item.id === 'say_better' ? ' say-better' : ''}`}
                onClick={() => onAction(item.id)}
                disabled={blocked}
                data-tool={item.id}
              >
                <span className="msg-sheet-action-icon" aria-hidden="true">{icon ? <ChatIcon name={icon} size={20} /> : item.icon}</span>
                <span className="msg-sheet-action-label">{item.label}</span>
                {blocked && <span className="msg-sheet-action-hint">Needs internet</span>}
              </button>
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
