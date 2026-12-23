import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../../pages/MorePage.css';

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
