/**
 * The chat's icons: one set of 24-grid line icons in the current text colour, so a button reads the same on
 * every device (emoji glyphs differ per system and carry colours of their own). Decorative — the button
 * around one has the label.
 */
import type { ReactNode } from 'react';

const PATHS = {
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </>
  ),
  video: (
    <>
      <rect x="2.5" y="6" width="13" height="12" rx="3" />
      <path d="m15.5 11 6-3.5v9l-6-3.5" />
    </>
  ),
  more: (
    <g fill="currentColor" stroke="none">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </g>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M6.5 10h.01M10.2 10h.01M13.9 10h.01M17.5 10h.01M8 14h8" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </>
  ),
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  smile: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  checkDouble: <path d="m2.5 12.5 4.5 4.5L16 8M11.5 16.5l.5.5L21.5 7.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  pin: <path d="M12 16v5M8.5 3.5h7l-1 6.5 3 3.5v2.5h-11v-2.5l3-3.5z" />,
  edit: <path d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" />,
  retake: <path d="M4 12a8 8 0 1 1 2.6 5.9M4 12V7M4 12h5" />,
  camera: (
    <>
      <path d="M3 9a2 2 0 0 1 2-2h2.5L9 4.5h6L16.5 7H19a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="9.5" r="1.7" />
      <path d="m4 18 5.5-5 4 3.5L16.5 14l4 3.5" />
    </>
  ),
  film: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m10 9 5 3-5 3z" />
    </>
  ),
  file: <path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5zM13.5 3v5.5H19M9 13h6M9 16.5h4" />,
  bulb: <path d="M9 18h6M10 21h4M8.2 14.8A6 6 0 1 1 15.8 14.8c-.6.6-.8 1.2-.8 2H9c0-.8-.2-1.4-.8-2z" />,
  sparkle: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16.5v4M17 18.5h4" />,
  coach: <path d="M2.5 9.5 12 5l9.5 4.5L12 14zM6.5 11.5V16c1.5 1.6 3.4 2.4 5.5 2.4s4-.8 5.5-2.4v-4.5M21.5 9.5V15" />,
  reply: <path d="M9.5 6 4 11.5 9.5 17M4 11.5h9.5a6 6 0 0 1 6 6V19" />,
  forward: <path d="M14.5 6 20 11.5 14.5 17M20 11.5h-9.5a6 6 0 0 0-6 6V19" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
      <path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.500H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.500h2.5" />
    </>
  ),
  translate: <path d="M3.5 6h10M8.5 3.500V6M11.5 6c-.8 4-3.6 7.2-7.5 9M6 9.500c1.2 2.4 3.2 4.3 5.5 5.500M12.5 20.500l4-9.5 4 9.500M14 17.500h5" />,
  cards: (
    <>
      <rect x="3.5" y="7" width="12" height="14" rx="2.5" />
      <path d="M8 7V5.500A2.5 2.5 0 0 1 10.5 3H18a2.5 2.5 0 0 1 2.5 2.500v9A2.5 2.5 0 0 1 18 17h-2.5" />
    </>
  ),
  cardPlus: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="3" />
      <path d="M12 9v6M9 12h6" />
    </>
  ),
  speaker: <path d="M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" />,
  chat: <path d="M20.5 11.500a8 8 0 0 1-11.6 7.100L4 20l1.4-4.400A8 8 0 1 1 20.5 11.500z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.500M12 7.500h.01" />
    </>
  ),
  trash: <path d="M4 6.500h16M9 6.500V4h6v2.500M6 6.500l1 13.500h10l1-13.500M10 10.500v6M14 10.500v6" />,
  select: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.7 2.700L16 9.5" />
    </>
  ),
  eraser: <path d="m4 15 9.5-9.500a2 2 0 0 1 2.8 0l3.2 3.200a2 2 0 0 1 0 2.800L12 19H8zM9 10l5.5 5.500M12 19h8" />,
  headphones: <path d="M4 15v-3a8 8 0 0 1 16 0v3M4 14.500h2.500a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5.500A1.5 1.5 0 0 1 4 18.500zM20 14.500h-2.500a1 1 0 0 0-1 1V19a1 1 0 0 0 1 1h1a1.5 1.5 0 0 0 1.5-1.500z" />,
  eyeOff: <path d="M4 4l16 16M9.9 5.800A9.7 9.7 0 0 1 12 5.500c5 0 8.5 4.5 9.5 6.5-.4.8-1.2 2-2.4 3.200M6.3 7.700C4.3 9 3 11 2.5 12c1 2 4.5 6.5 9.5 6.5 1.7 0 3.2-.5 4.5-1.200M10 10a2.8 2.8 0 0 0 4 4" />,
  play: <path d="M8 5.500v13l10.5-6.500z" fill="currentColor" />,
  pause: <path d="M8.5 5.500v13M15.5 5.500v13" strokeWidth={3.5} />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  compose: <path d="M20 12.500V18a2.5 2.5 0 0 1-2.5 2.500H6A2.5 2.5 0 0 1 3.5 18V6.500A2.5 2.5 0 0 1 6 4h5.500M10 14.500l.5-3L18.3 3.700a1.8 1.8 0 0 1 2.5 2.500L13 14z" />,
  person: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  book: <path d="M12 6.5C10 5 7.5 4.5 4 4.500v13.500c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4.500c-3.5 0-6 .5-8 2zM12 6.500V20" />,
  flag: <path d="M6 21V4M6 5c4-2.5 7 2 12 0v9c-5 2-8-2.5-12 0" />,
  note: <path d="M6 4h12a1.5 1.5 0 0 1 1.5 1.500V15L15 19.500H6A1.5 1.5 0 0 1 4.5 18V5.500A1.5 1.5 0 0 1 6 4zM19.5 15H16.500a1.5 1.5 0 0 0-1.5 1.500v3M8.5 9h7M8.5 12.500h4" />,
} satisfies Record<string, ReactNode>;

export type ChatIconName = keyof typeof PATHS;

export function ChatIcon({ name, size = 22 }: { name: ChatIconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={size <= 16 ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
