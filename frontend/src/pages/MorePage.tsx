import { CONNECTIONS_TITLE } from '@shared/chats/personLinks';
import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useNavRole } from '../components/nav/useNavRole';
import { APP_MODE_OPTIONS } from '@shared/nav/appMode';
import { useMaintenanceActions } from '../components/nav/useMaintenanceActions';
import { getPendingFeatureRequestCount } from '../api/client';
import { listLibrary } from '../api/lessonEditor';
import { useFeedback } from '../components/feedback/FeedbackProvider';
import './MorePage.css';

interface RowProps {
  icon: string;
  label: string;
  desc?: string;
  to?: string;
  /** A page outside the app (a full load, e.g. the public 🌍 Map quiz at /maps). */
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  badge?: ReactNode;
}

/** One 56px row: icon · label + one-line description · chevron. */
export function NavRow({ icon, label, desc, to, href, onClick, disabled, danger, badge }: RowProps) {
  const body = (
    <>
      <span className="nav-row-icon" aria-hidden="true">{icon}</span>
      <span className="nav-row-text">
        <span className="nav-row-label">
          {label}
          {badge}
        </span>
        {desc && <span className="nav-row-desc">{desc}</span>}
      </span>
      <span className="nav-row-chevron" aria-hidden="true">›</span>
    </>
  );
  const className = `nav-row${danger ? ' nav-row-danger' : ''}`;
  if (to) {
    return <Link to={to} className={className}>{body}</Link>;
  }
  if (href) {
    return <a href={href} className={className}>{body}</a>;
  }
  return (
    <button type="button" className={className} onClick={onClick} disabled={disabled}>
      {body}
    </button>
  );
}

export function NavSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="nav-section">
      <h2 className="nav-section-title">{title}</h2>
      <div className="nav-list">{children}</div>
    </section>
  );
}

/**
 * The More tab. Replaces the 15-item avatar dropdown: grouped, every row
 * 56px, tools first, plumbing last (and collapsed).
 */
export function MorePage() {
  const { user, logout } = useAuth();
  const role = useNavRole();
  const maintenance = useMaintenanceActions();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const { openFeedback } = useFeedback();

  // The Lesson Library is a teaching tool: shown to anyone with students,
  // anyone who already has library items (a tutor between students), and
  // admins (so the exercise catalogue is one tap away whatever the role).
  const libraryQuery = useQuery({
    queryKey: ['lesson-library-count'],
    queryFn: async () => (await listLibrary()).length,
    enabled: !role.hasStudents && !role.isTutorAccount && !user?.is_admin && role.loaded,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const showTeaching = role.hasStudents || role.teacherApp || !!user?.is_admin || (libraryQuery.data ?? 0) > 0;

  const pendingQuery = useQuery({
    queryKey: ['pending-feature-requests'],
    queryFn: getPendingFeatureRequestCount,
    enabled: !!user?.is_admin,
    retry: false,
  });
  const pendingCount = pendingQuery.data ?? 0;
  // "Use the app as" matters to someone on both sides: shown under the profile card, set in Settings.
  const showAppMode = role.hasStudents || user?.role === 'tutor' || !!user?.app_mode;
  const appModeLabel = (role.teacherApp ? 'a teacher' : 'a learner') + (user?.app_mode ? '' : ` (${APP_MODE_OPTIONS[0].label.toLowerCase()})`);

  return (
    <div className="page">
      <div className="container more-page">
        <h1>More</h1>

        {user && (
          <Link to="/profile" className="more-user-card" aria-label="Edit your profile">
            {user.picture_url ? (
              <img src={user.picture_url} alt="" className="more-user-avatar" />
            ) : (
              <span className="more-user-avatar more-user-avatar-placeholder">
                {user.name?.[0] || user.email?.[0] || '?'}
              </span>
            )}
            <span className="nav-row-text">
              <span className="nav-row-label">{user.name || 'You'}</span>
              <span className="nav-row-desc">Edit profile · {user.email}</span>
            </span>
            <span className="nav-row-chevron" aria-hidden="true">›</span>
          </Link>
        )}

        {/* A learner who has students: no Students tab, so their students are the first thing here. */}
        {showAppMode && (
          <div className="nav-list more-app-mode">
            {!role.teacherApp && role.hasStudents && (
              <NavRow icon="👥" label="My students" desc="Progress, homework, messages" to="/connections" />
            )}
            <NavRow icon="🔁" label="Use the app as" desc={`Now: ${appModeLabel}`} to="/settings" />
          </div>
        )}

        {/* Decks left the tab bar for Chats (docs/CHAT.md "Chats tab"): first row here. */}
        <NavSection title="Decks">
          <NavRow
            icon="🗃️"
            label="Decks"
            desc={role.isTutorAccount || role.isTutorOnly ? 'Homework decks you write · search every card' : 'Your decks, the study queue · search every card'}
            to="/decks"
          />
          {!role.isTutorAccount && (
            <NavRow icon="↑" label="Up next" desc="The words you learn next, in your order · today’s ⚡" to="/up-next" />
          )}
          {!role.isTutorAccount && (
            <NavRow icon="⏸️" label="Suspended & snoozed cards" desc="Cards you took out of study for now" to="/cards/held" />
          )}
        </NavSection>

        {/* Homework library and Lesson materials left the menus (Minghui, Oct 2026): their routes still
            work for old links, the student page shows each student's homework, and materials are added /
            presented from a call (⋯ → Present material). */}
        {role.isTutorAccount ? (
          <>
            <NavSection title="Teaching">
              <NavRow icon="👥" label="Students" desc="Progress, homework, messages" to="/connections" />
              <NavRow icon="🗂️" label="Lesson Library" desc="Mini lessons you assign — tap one to try it" to="/library" />
              <NavRow icon="🧭" label="Exercise catalogue" desc="All exercise types · try a sample" to="/library/catalogue" />
              <NavRow icon="📚" label="Readers" desc="Graded stories to share with students" to="/readers" />
              <NavRow icon="📹" label="Video calls (beta)" desc="Lessons with a whiteboard, then a transcript" to="/calls" />
              <NavRow icon="🧪" label="Group class (prototype)" desc="Teach a few students together on one call — an experiment" to="/group-classes" />
            </NavSection>
            <NavSection title="Tools">
              <NavRow icon="✦" label="Ask Claude / Coach" desc="Ask, check or translate — in your Chats" to="/chats?compose=1" />
              <NavRow icon="🔍" label="Sentence Breakdown" desc="Split any sentence into words" to="/analyze" />
              <NavRow icon="📱" label="Phone practice" desc="手机练习 · Real-life tasks on a simulated Chinese phone" to="/phone" />
              <NavRow icon="🤝" label="Games in person" desc="A game for two on both your phones — they scan a QR code" to="/in-person" />
              <NavRow icon="🀄" label="麻将 Mahjong" desc="Practise against bots — any regional rules, offline · in a call: ⋯ → 🎲" to="/mahjong" />
              <NavRow icon="📅" label="Dates by ear (听日期)" desc="Hear a date, tap it in — how many in a minute?" to="/practice/dates" />
              <NavRow icon="📺" label="Watch" desc="追剧 · Chinese TV on YouTube, line by line" to="/watch" />
              <NavRow icon="🎧" label="My audio" desc="Your own audio files, transcribed — real voices for your words" to="/my-audio" />
              <NavRow icon="📜" label="成语 Idioms (beta)" desc="The story behind each idiom, and how to use it" to="/idioms" />
              <NavRow icon="🌀" label="梗 Meme review · prototype" desc="What the Chinese internet said this month — with real sources" to="/meme-review" />
            </NavSection>
          </>
        ) : (<>
        <NavSection title="Practice">
          <NavRow icon="✦" label="Ask Claude / Coach" desc="Ask anything, check or explain a sentence — in your Chats" to="/chats?compose=1" />
          <NavRow icon="🔍" label="Sentence Breakdown" desc="Split any sentence into words" to="/analyze" />
          {!role.isTutorOnly && (
            <NavRow icon="📚" label="Readers" desc="Short stories at your level" to="/readers" />
          )}
          <NavRow icon="🎓" label="Mini Lessons" desc="Lessons made for you, mixed into study" to="/lessons" />
          {!role.isTutorOnly && (
            <NavRow icon="💬" label="Claude conversations" desc="Everything you asked Claude about your cards" to="/claude-chats" />
          )}
          <NavRow icon="✍️" label="Write characters (preview)" desc="Stroke order, checked stroke by stroke" to="/practice/strokes" />
          <NavRow icon="🎮" label="Quests" desc="Carry out instructions in a tiny world" to="/quests" />
          <NavRow icon="🔎" label="Picture hunt" desc="看图找词 · Name what you see in a picture" to="/picture-hunt" />
          <NavRow icon="🎧" label="Tone ear (听声调)" desc="Hear a word, tap which one — your words that differ by tone" to="/practice/tones" />
          <NavRow icon="🗺️" label="China map (中国地图)" desc="Name the provinces, then their cities — a little each day" to="/practice/geography" />
          <NavRow icon="🌍" label="Map quiz (public)" desc="China, India, USA, Brazil, Russia — a daily 10 to share with friends, no account" href="/maps" />
          <NavRow icon="📅" label="Dates by ear (听日期)" desc="Hear a date, tap it in — how many in a minute?" to="/practice/dates" />
          <NavRow icon="💬" label="Conversation helper (beta)" desc="Talking with someone? New words pop up as they say them" to="/conversation" />
          <NavRow icon="🤝" label="Games in person" desc="Play a game for two on both your phones — they scan a QR code" to="/in-person" />
          <NavRow icon="🀄" label="麻将 Mahjong" desc="Practise against bots — Northeast rules or any region, works offline" to="/mahjong" />
          <NavRow icon="📱" label="Phone practice" desc="手机练习 · Book trains, order food, call a car on a Chinese phone" to="/phone" />
          <NavRow icon="📜" label="成语 Idioms (beta)" desc="The story behind each idiom, and how to use it" to="/idioms" />
          <NavRow icon="🌀" label="梗 Meme review · prototype" desc="What the Chinese internet said this month — with real sources" to="/meme-review" />
          <NavRow icon="🎬" label="Clips (beta)" desc="Short vertical clips on your words — double-tap to dig deeper" to="/clips" />
          <NavRow icon="📺" label="Watch" desc="追剧 · Chinese TV on YouTube — replay a line, tap any word" to="/watch" />
          <NavRow icon="🎧" label="My audio" desc="Your own audio files, transcribed — real voices for your words" to="/my-audio" />
          <NavRow icon="🎧" label="Audio lessons" desc="Listen on the train, or fall asleep to slow Chinese" to="/audio-lessons" />
          <NavRow icon="📹" label="Video calls (beta)" desc="Live lessons with a whiteboard, then a transcript" to="/calls" />
          <NavRow icon="🥽" label="VR (beta)" desc="Study, readers and homework in a headset — grab the windows" to="/vr" />
          <NavRow icon="🌏" label="VR worlds (beta)" desc="语言世界 · A kitchen to explore: pick things up, do what it says in Chinese" to="/vr/worlds" />
        </NavSection>

        {!role.isTutorOnly && (
          <NavSection title="From your tutor">
            {/* The learner's Tutor tab went (Nov 2026): requests, invites, remove a connection. */}
            {!role.hasStudents && (
              <NavRow icon="🤝" label={CONNECTIONS_TITLE} desc="Your tutors, requests · invite a tutor" to="/connections" />
            )}
            <NavRow icon="✅" label="Homework" desc="One-off practice with a due date" to="/homework" />
            <NavRow icon="🗒" label="Tutor notes" desc="Comments on your recordings and flagged cards" to="/tutor-notes" />
            <NavRow
              icon="📝"
              label="Lesson Notes"
              desc={role.hasTutor ? 'Paste what your tutor sent you' : 'Notes from lessons, for readers and sentences'}
              to="/lesson-notes"
            />
          </NavSection>
        )}

        {showTeaching && (
          <NavSection title="Teaching">
            <NavRow icon="🗂️" label="Lesson Library" desc="Lessons you assign to students" to="/library" />
            <NavRow icon="🧭" label="Exercise catalogue" desc="All exercise types · try a sample" to="/library/catalogue" />
            {(role.hasStudents || !!user?.is_admin) && (
              <NavRow icon="🧪" label="Group class (prototype)" desc="Teach a few students together on one call — an experiment" to="/group-classes" />
            )}
          </NavSection>
        )}
        </>)}

        <NavSection title="Account">
          <NavRow
            icon="👤"
            label="Profile"
            desc={role.isTutorOnly || role.isTutorAccount ? 'Name, photo, about me for students, time zone' : 'Name, photo, about me, bio, time zone'}
            to="/profile"
          />
          <NavRow
            icon="⚙️"
            label="Settings"
            desc={role.isTutorOnly ? 'Backup · Start on' : 'Offline audio · Backup · Start on'}
            to="/settings"
          />
          <NavRow
            icon="💬"
            label="Send feedback"
            desc="Something wrong, or an idea? With a screenshot of the app"
            onClick={() => openFeedback('menu')}
          />
          <NavRow icon="🚪" label="Sign out" onClick={() => { logout(); }} danger />
        </NavSection>

        <section className="nav-section">
          <button
            type="button"
            className="nav-section-toggle"
            onClick={() => setShowAdvanced(v => !v)}
            aria-expanded={showAdvanced}
            aria-controls="more-advanced"
          >
            <span className="nav-section-title" style={{ margin: 0 }}>Advanced</span>
            <span className="nav-section-toggle-hint">
              {showAdvanced ? 'Hide' : 'Duplicate finder · Full sync · Update app · Debug · Sentence coverage'}
            </span>
            <span className={`nav-row-chevron nav-section-toggle-chevron${showAdvanced ? ' open' : ''}`} aria-hidden="true">›</span>
          </button>
          {showAdvanced && (
            <div className="nav-list" id="more-advanced">
              <NavRow icon="🪞" label="Duplicate Finder" desc="Find words that appear in more than one deck" to="/duplicate-finder" />
              <NavRow icon="💬" label="Sentence Coverage" desc="Example-sentence generation status" to="/settings/sentences" />
              <NavRow
                icon="🔄"
                label={maintenance.isSyncing ? 'Syncing…' : 'Full Sync'}
                desc="Reconcile all reviews with the server and recompute every card"
                onClick={maintenance.fullSync}
                disabled={maintenance.isSyncing}
              />
              <NavRow
                icon="⬇️"
                label={maintenance.isUpdating ? 'Checking…' : 'Update App'}
                desc="Check for a new version now"
                onClick={maintenance.updateApp}
                disabled={maintenance.isUpdating}
              />
              <NavRow
                icon="🐞"
                label={maintenance.debugConsoleOn ? 'Debug Console: On' : 'Debug Console: Off'}
                desc="On-device devtools (reloads the app)"
                onClick={maintenance.toggleDebugConsole}
              />
              <NavRow
                icon="🧪"
                label={maintenance.isDumping ? 'Building dump…' : 'Copy Debug Dump'}
                desc="Copy logs and local state for a bug report"
                onClick={maintenance.copyDump}
                disabled={maintenance.isDumping}
              />
              {user?.is_admin && (
                <NavRow
                  icon="🛠️"
                  label="Admin"
                  desc="Users, invites, feature requests"
                  to="/admin"
                  badge={pendingCount > 0 ? <span className="nav-row-badge">{pendingCount}</span> : undefined}
                />
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
