import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { CONNECTIONS_TITLE } from '@shared/chats/personLinks';
import {
  getMyRelationships,
  createRelationship,
  acceptRelationship,
  removeRelationship,
  cancelInvitation,
} from '../api/client';
import {
  TutorRelationshipWithUsers,
  RelationshipRole,
  PendingInvitationWithInviter,
  getOtherUserInRelationship,
  isClaudeUser,
} from '../types';
import { Loading, ErrorMessage } from '../components/Loading';
import { useAuth } from '../contexts/AuthContext';
import { useNetwork } from '../contexts/NetworkContext';
import { OfflineWarning } from '../components/OfflineWarning';
import { InviteSheet } from '../components/invites/InviteSheet';
import { InviteList } from '../components/invites/InviteList';
import { StudentsDashboard } from '../components/tutor/StudentsDashboard';
import { CalendarHomeCards } from '../components/calendar/CalendarCard';
import { ProfileChip } from '../components/profile/ProfileChip';
import { listInvites, revokeInvite } from '../api/invites';
import './ConnectionsPage.css';

const INVITE_GATE_MESSAGE = 'Only approved inviters can invite new people — ask Jerome to enable inviting for you. (You can still connect with anyone who already has an account.)';

/**
 * Connections. For a tutor with at least one active student this is the
 * Students dashboard (one card per student, pending invite links, homework
 * decks). "My Tutors" only renders when the account has a tutor, and the
 * plain "My Students" list is gone — the dashboard replaces it.
 */
export function ConnectionsPage() {
  const { user } = useAuth();
  const { isOnline } = useNetwork();
  const queryClient = useQueryClient();
  const canInvite = !!user?.can_invite || !!user?.is_admin;
  const [showInviteSheet, setShowInviteSheet] = useState(false);
  // `?invite=1` (e.g. from the Chats tab's new-chat picker) opens the connect-by-email form.
  const [searchParams] = useSearchParams();
  const [showInviteForm, setShowInviteForm] = useState(() => searchParams.get('invite') === '1');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);

  const relationshipsQuery = useQuery({
    queryKey: ['relationships'],
    queryFn: getMyRelationships,
  });

  const hasStudents = (relationshipsQuery.data?.students.length ?? 0) > 0;
  // A learner (no students) mostly invites a tutor: "They'll teach me" first.
  const [inviteRole, setInviteRole] = useState<RelationshipRole>(() => (searchParams.get('invite') === '1' ? 'student' : 'tutor'));

  // The full invite list (used / expired too) is only interesting when there
  // is no dashboard to show the pending ones.
  const invitesQuery = useQuery({
    queryKey: ['invites', 'mine'],
    queryFn: () => listInvites(false),
    enabled: canInvite && relationshipsQuery.isSuccess,
  });

  const revokeInviteMutation = useMutation({
    mutationFn: revokeInvite,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invites'] });
      queryClient.invalidateQueries({ queryKey: ['tutor-dashboard'] });
    },
  });

  const createMutation = useMutation({
    mutationFn: ({ email, role }: { email: string; role: RelationshipRole }) =>
      createRelationship(email, role),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['relationships'] });
      queryClient.invalidateQueries({ queryKey: ['tutor-dashboard'] });
      setShowInviteForm(false);
      setInviteEmail('');
      setInviteError(null);
      if (result.type === 'invitation') {
        setInviteSuccess(`Invitation sent to ${result.data.recipient_email}`);
        setTimeout(() => setInviteSuccess(null), 5000);
      }
    },
    onError: (error: Error) => {
      setInviteError(error.message);
    },
  });

  const acceptMutation = useMutation({
    mutationFn: acceptRelationship,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['relationships'] });
      queryClient.invalidateQueries({ queryKey: ['tutor-dashboard'] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: removeRelationship,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['relationships'] });
    },
  });

  const cancelInvitationMutation = useMutation({
    mutationFn: cancelInvitation,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['relationships'] });
    },
  });

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviteError(null);
    createMutation.mutate({ email: inviteEmail.trim(), role: inviteRole });
  };

  if (relationshipsQuery.isLoading) {
    return <Loading />;
  }

  if (relationshipsQuery.error) {
    return <ErrorMessage message="Failed to load connections" />;
  }

  const relationships = relationshipsQuery.data!;
  const { pending_incoming, pending_outgoing, pending_invitations } = relationships;
  // The legacy "Claude AI · Practice Chinese conversations" pseudo-connection is hidden: role-plays
  // are Claude threads now (Chats → ✏️ → 🎭 Practice a situation). Its data is kept.
  const tutors = relationships.tutors.filter((rel) => !isClaudeUser(getOtherUserInRelationship(rel, user!.id).id));

  const renderInvitationInfo = (inv: PendingInvitationWithInviter) => (
    <div className="connection-user">
      <div className="connection-avatar connection-avatar-placeholder">
        {inv.recipient_email[0].toUpperCase()}
      </div>
      <div className="connection-user-info">
        <span className="connection-name">{inv.recipient_email}</span>
        <span className="connection-email">Not signed up yet</span>
      </div>
    </div>
  );

  const renderUserInfo = (rel: TutorRelationshipWithUsers) => {
    const otherUser = getOtherUserInRelationship(rel, user!.id);
    const isClaude = isClaudeUser(otherUser.id);
    return (
      <div className="connection-user">
        {isClaude ? (
          <div className="connection-avatar connection-avatar-ai">🤖</div>
        ) : otherUser.picture_url ? (
          <img src={otherUser.picture_url} alt="" className="connection-avatar" />
        ) : (
          <div className="connection-avatar connection-avatar-placeholder">
            {(otherUser.name || otherUser.email || '?')[0].toUpperCase()}
          </div>
        )}
        <div className="connection-user-info">
          <span className="connection-name">
            {otherUser.name || 'Unknown'}
            {isClaude && <span className="connection-ai-badge">AI</span>}
          </span>
          <span className="connection-email">
            {isClaude ? 'Practice Chinese conversations' : otherUser.email}
          </span>
        </div>
      </div>
    );
  };

  const getPendingDescription = (rel: TutorRelationshipWithUsers) => {
    const otherUser = getOtherUserInRelationship(rel, user!.id);
    const otherName = otherUser.name || otherUser.email || 'Someone';
    if (rel.requester_id !== user!.id) {
      return rel.requester_role === 'tutor'
        ? `${otherName} wants to be your tutor`
        : `${otherName} wants you to be their tutor`;
    }
    return '';
  };

  const allInvites = invitesQuery.data ?? [];
  const nonPendingInvites = allInvites.filter((i) => !(i.status === 'active' && i.use_count === 0));

  return (
    <div className="page">
      <div className="container">
        <div className="connections-header">
          <h1>{hasStudents ? 'My students' : CONNECTIONS_TITLE}</h1>
          <div className="connections-header-actions">
          {hasStudents && <ProfileChip />}
          {canInvite ? (
            <button
              className="btn btn-primary"
              onClick={() => setShowInviteSheet(true)}
              disabled={!isOnline}
            >
              + Invite student
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={() => setShowInviteForm(!showInviteForm)}
            >
              {showInviteForm ? 'Cancel' : '+ Invite'}
            </button>
          )}
          </div>
        </div>

        {/* The teacher's app opens here: a lesson time to answer, or "You're in Tokyo now" (docs/CALENDAR.md) */}
        <CalendarHomeCards />

        {showInviteSheet && (
          <InviteSheet
            onClose={() => setShowInviteSheet(false)}
            onCreated={() => {
              queryClient.invalidateQueries({ queryKey: ['invites'] });
              queryClient.invalidateQueries({ queryKey: ['tutor-dashboard'] });
            }}
          />
        )}

        {canInvite && (
          <p className="invite-gate-note">
            Send someone a link and they're in with one tap. Already have an account?{' '}
            <button type="button" className="btn-link" onClick={() => setShowInviteForm(!showInviteForm)}>
              {showInviteForm ? 'Hide' : 'Connect by email'}
            </button>
          </p>
        )}

        {inviteSuccess && (
          <div className="card mb-4 invite-success">
            <p className="text-success">{inviteSuccess}</p>
          </div>
        )}

        {showInviteForm && (
          <div className="card mb-4 invite-form">
            <h3>{canInvite ? 'Connect by email' : 'Invite Someone'}</h3>
            {!canInvite && (
              <p className="invite-gate-note">
                Enter the email of someone who already uses the app. {INVITE_GATE_MESSAGE}
              </p>
            )}
            <form onSubmit={handleInvite}>
              <div className="form-group">
                <label htmlFor="invite-email">Their Email</label>
                <input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="email@example.com"
                  required
                />
              </div>
              <div className="form-group">
                <label>I want to be their...</label>
                <div className="role-options">
                  <label className={`role-option ${inviteRole === 'tutor' ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="role"
                      value="tutor"
                      checked={inviteRole === 'tutor'}
                      onChange={() => setInviteRole('tutor')}
                    />
                    <span className="role-icon">Tutor</span>
                    <span className="role-desc">I'll teach them</span>
                  </label>
                  <label className={`role-option ${inviteRole === 'student' ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="role"
                      value="student"
                      checked={inviteRole === 'student'}
                      onChange={() => setInviteRole('student')}
                    />
                    <span className="role-icon">Student</span>
                    <span className="role-desc">They'll teach me</span>
                  </label>
                </div>
              </div>
              {inviteError && (
                <p className="text-error mb-2">
                  {inviteError.startsWith('Only approved inviters') ? INVITE_GATE_MESSAGE : inviteError}
                </p>
              )}
              <div className="mb-2">
                <OfflineWarning message="You're offline. Invites can't be sent right now." />
              </div>
              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={!isOnline || createMutation.isPending}
              >
                {createMutation.isPending ? 'Sending...' : 'Send Invite'}
              </button>
            </form>
          </div>
        )}

        {/* Students dashboard: cards, pending invite links, homework decks */}
        {hasStudents && <StudentsDashboard canInvite={canInvite} />}

        {/* Without a dashboard, the invite links live here */}
        {!hasStudents && canInvite && allInvites.length > 0 && (
          <div className="connections-section">
            <h2>Invites I've sent</h2>
            <InviteList
              invites={allInvites}
              onRevoke={(id) => revokeInviteMutation.mutateAsync(id).then(() => undefined)}
            />
          </div>
        )}

        {/* Pending Incoming */}
        {pending_incoming.length > 0 && (
          <div className="connections-section">
            <h2>Pending Requests</h2>
            <div className="connections-list">
              {pending_incoming.map((rel) => (
                <div key={rel.id} className="connection-card pending">
                  {renderUserInfo(rel)}
                  <p className="connection-description">{getPendingDescription(rel)}</p>
                  <div className="connection-actions">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => acceptMutation.mutate(rel.id)}
                      disabled={acceptMutation.isPending}
                    >
                      Accept
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        if (confirm('Decline this request?')) {
                          removeMutation.mutate(rel.id);
                        }
                      }}
                      disabled={removeMutation.isPending}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pending Outgoing */}
        {pending_outgoing.length > 0 && (
          <div className="connections-section">
            <h2>Sent Requests</h2>
            <div className="connections-list">
              {pending_outgoing.map((rel) => {
                const otherUser = getOtherUserInRelationship(rel, user!.id);
                return (
                  <div key={rel.id} className="connection-card pending outgoing">
                    {renderUserInfo(rel)}
                    <p className="connection-description">
                      Waiting for {otherUser.name || otherUser.email} to accept
                    </p>
                    <div className="connection-actions">
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (confirm('Cancel this request?')) {
                            removeMutation.mutate(rel.id);
                          }
                        }}
                        disabled={removeMutation.isPending}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pending email invitations (to non-users) */}
        {pending_invitations && pending_invitations.length > 0 && (
          <div className="connections-section">
            <h2>Pending Invitations</h2>
            <p className="section-subtitle">Waiting for these people to sign up</p>
            <div className="connections-list">
              {pending_invitations.map((inv) => (
                <div key={inv.id} className="connection-card pending invitation">
                  {renderInvitationInfo(inv)}
                  <p className="connection-description">
                    Invited as your {inv.inviter_role === 'tutor' ? 'student' : 'tutor'}
                  </p>
                  <div className="connection-actions">
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        if (confirm('Cancel this invitation?')) {
                          cancelInvitationMutation.mutate(inv.id);
                        }
                      }}
                      disabled={cancelInvitationMutation.isPending}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* My Tutors — only for accounts that have one */}
        {tutors.length > 0 && (
          <div className="connections-section">
            <h2>My Tutors</h2>
            <div className="connections-list">
              {tutors.map((rel) => (
                <Link
                  key={rel.id}
                  to={`/connections/${rel.id}`}
                  className="connection-card active"
                >
                  {renderUserInfo(rel)}
                  <span className="connection-role-badge tutor">Tutor</span>
                  <span className="connection-arrow">→</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Used / expired invite links, out of the way once there is a dashboard */}
        {hasStudents && canInvite && nonPendingInvites.length > 0 && (
          <details className="connections-section connections-details">
            <summary>Older invite links ({nonPendingInvites.length})</summary>
            <InviteList
              invites={nonPendingInvites}
              onRevoke={(id) => revokeInviteMutation.mutateAsync(id).then(() => undefined)}
            />
          </details>
        )}

        {!hasStudents && tutors.length === 0 && pending_incoming.length === 0 && pending_outgoing.length === 0 && (pending_invitations?.length ?? 0) === 0 && (
          <p className="connections-empty">
            {canInvite
              ? 'No one is connected yet. Tap + Invite student to create a link, or connect by email with someone who already has an account.'
              : 'No one is connected yet. Invite someone who already has an account by email.'}
          </p>
        )}
      </div>
    </div>
  );
}
