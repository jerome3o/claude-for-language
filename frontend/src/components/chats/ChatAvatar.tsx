import { useState } from 'react';
import { chatInitial } from '@shared/chats/inbox';
import { CLAUDE_AI_USER_ID } from '../../types';

/** Avatar colours for people without a picture, picked by a hash of their id (each ≥ 4.5:1 under a white letter). */
const AVATAR_COLORS = ['#2c6bed', '#0b7a43', '#b4520a', '#8a35d6', '#c5221f', '#0b7480', '#b0185a', '#5f6368'];

function avatarColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

/** A person's round picture, else their initial on their colour — the same in the list and in the chat's header. */
export function ChatAvatar({ person, size = 40 }: { person: { id: string; name: string | null; picture_url: string | null }; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (person.id === CLAUDE_AI_USER_ID) return <ClaudeAvatar size={size} />;
  if (person.picture_url && !broken) {
    return <img className="chats-avatar" style={style} src={person.picture_url} alt="" onError={() => setBroken(true)} />;
  }
  return (
    <span className="chats-avatar" style={{ ...style, background: avatarColor(person.id) }} aria-hidden="true">
      {chatInitial(person)}
    </span>
  );
}

export function ClaudeAvatar({ size = 40 }: { size?: number }) {
  return (
    <span className="chats-avatar chats-avatar-claude" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      ✦
    </span>
  );
}
