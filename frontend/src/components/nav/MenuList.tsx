import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import './menu.css';

export interface MenuRowProps {
  icon: string;
  label: string;
  /** Its Chinese name, after the label. */
  zh?: string;
  desc?: string;
  to: string;
  /** A page outside the app shell: a full load. */
  external?: boolean;
  onOpen?: () => void;
  badge?: ReactNode;
  testId?: string;
}

/**
 * One row of a menu card (More, its groups, Settings, search results): icon · name · a short line.
 * The page it opens knows it came from a menu, so its ‹ goes back here (MenuBack).
 */
export function MenuRow({ icon, label, zh, desc, to, external, onOpen, badge, testId }: MenuRowProps) {
  const body = (
    <>
      <span className="menu-row-icon" aria-hidden="true">{icon}</span>
      <span className="menu-row-text">
        <span className="menu-row-label">
          {label}
          {zh && <span className="menu-row-zh" lang="zh"> {zh}</span>}
          {badge}
        </span>
        {desc && <span className="menu-row-desc">{desc}</span>}
      </span>
      <span className="menu-row-chevron" aria-hidden="true">{external ? '↗' : '›'}</span>
    </>
  );
  return external ? (
    <a href={to} className="menu-row" onClick={onOpen} data-testid={testId}>{body}</a>
  ) : (
    <Link to={to} state={{ fromMenu: true }} className="menu-row" onClick={onOpen} data-testid={testId}>{body}</Link>
  );
}

/** Rows in one card, a hairline between them. */
export function MenuCard({ children, label, className = '', testId }: { children: ReactNode; label?: string; className?: string; testId?: string }) {
  return <nav className={`menu-card ${className}`} aria-label={label} data-testid={testId}>{children}</nav>;
}

/** ‹ to where the menu was (a group, the search results); opened from a link elsewhere, to `to`. */
export function MenuBack({ to, label }: { to: string; label: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const fromMenu = !!(location.state as { fromMenu?: boolean } | null)?.fromMenu;
  return (
    <Link
      to={to}
      className="menu-back"
      onClick={(e) => {
        if (!fromMenu || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(-1);
      }}
    >
      ‹ {label}
    </Link>
  );
}
