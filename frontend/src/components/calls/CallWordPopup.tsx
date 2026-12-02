/**
 * 🔔 Word pop-ups in a video call (docs/CONVERSATION_HELPER.md "In a video call"): the small card over
 * the stage — 汉字, pinyin, meaning — that fades by itself; a tap dismisses it.
 */
import { popupReasonLabel } from '@shared/conversation';
import type { ShownPopup } from '../../services/conversation/helper';

export function CallWordPopup({ popup, onDismiss }: { popup: ShownPopup; onDismiss: () => void }) {
  return (
    <button type="button" key={popup.id} className={`call-word-popup ${popup.reason}`} onClick={onDismiss} data-testid="call-word-popup" data-hanzi={popup.hanzi} aria-live="polite">
      <span className="cwp-label">{popupReasonLabel(popup.reason)}</span>
      <span className="cwp-main">
        <span className="cwp-hanzi" lang="zh-CN">{popup.hanzi}</span>
        <span className="cwp-text">
          <span className="cwp-pinyin">{popup.pinyin || ' '}</span>
          <span className="cwp-english">{popup.english || ' '}</span>
        </span>
      </span>
    </button>
  );
}
