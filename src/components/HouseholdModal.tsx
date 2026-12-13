import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  LogOut,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildHouseholdInviteLink,
  useKitchen,
} from '../context/KitchenContext';

interface HouseholdModalProps {
  isOpen: boolean;
  onClose: () => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function PendingInviteModal() {
  const {
    household,
    pendingInvite,
    pendingInviteError,
    joinHouseholdByCode,
    dismissPendingInvite,
    clearPendingInviteError,
  } = useKitchen();

  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!pendingInvite && !pendingInviteError) return null;

  const handleJoin = async () => {
    if (!pendingInvite) return;
    setJoining(true);
    setError(null);
    try {
      await joinHouseholdByCode(pendingInvite.inviteCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join household.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
        {pendingInvite ? (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-emerald-800 shrink-0" />
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Family Household Invite
                </h2>
              </div>
              <button
                type="button"
                disabled={joining}
                onClick={() => void dismissPendingInvite()}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Dismiss invite"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Invited to join</p>
                <p className="font-display text-xl font-bold text-slate-900 mt-0.5">
                  {pendingInvite.householdName}
                </p>
                <p className="text-xs text-slate-500 mt-1 tabular-nums">
                  Invite code:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {pendingInvite.inviteCode}
                  </span>
                </p>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed">
                Joining connects your account to this household&apos;s live recipes, pantry and freezer inventory, and weekly meal schedule.
                {household
                  ? ` Your current kitchen ("${household.name}") will remain saved if you ever rejoin it later.`
                  : ''}
              </p>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void dismissPendingInvite()}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {household ? 'Keep Current Kitchen' : 'Create My Own Kitchen'}
                </button>
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void handleJoin()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" />
                  {joining ? 'Joining...' : `Join ${pendingInvite.householdName}`}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Invite Link Not Valid
            </h2>
            <p className="text-sm text-slate-600">{pendingInviteError}</p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearPendingInviteError}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Continue
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function HouseholdModal({ isOpen, onClose }: HouseholdModalProps) {
  const {
    user,
    household,
    householdMembers,
    renameHousehold,
    regenerateInviteCode,
    joinHouseholdByCode,
    removeHouseholdMember,
    leaveCurrentHousehold,
  } = useKitchen();

  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);

  const [joinInput, setJoinInput] = useState('');
  const [joiningCode, setJoiningCode] = useState(false);
  const [removingUid, setRemovingUid] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && household) {
      setNameDraft(household.name);
      setFeedback(null);
      setError(null);
      setConfirmRotate(false);
      setJoinInput('');
    }
  }, [isOpen, household]);

  if (!isOpen || !user) return null;

  const isOwner = Boolean(household && household.ownerId === user.uid);
  const inviteLink = household ? buildHouseholdInviteLink(household.inviteCode) : '';

  const handleCopy = async (kind: 'code' | 'link', value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedType(kind);
      setTimeout(() => setCopiedType(null), 2000);
    } else {
      setError('Could not copy automatically. Please highlight and copy the code directly.');
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!household || !isOwner) return;
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === household.name) return;
    setSavingName(true);
    setError(null);
    setFeedback(null);
    try {
      await renameHousehold(trimmed);
      setFeedback('Household name updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename household.');
    } finally {
      setSavingName(false);
    }
  };

  const handleRegenerateCode = async () => {
    if (!isOwner) return;
    setRotatingCode(true);
    setError(null);
    setFeedback(null);
    try {
      const nextCode = await regenerateInviteCode();
      setConfirmRotate(false);
      setFeedback(`Generated new invite code ${nextCode}. Previous links are now deactivated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to regenerate invite code.');
    } finally {
      setRotatingCode(false);
    }
  };

  const handleJoinByInput = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinInput.trim()) return;
    setJoiningCode(true);
    setError(null);
    setFeedback(null);
    try {
      const joined = await joinHouseholdByCode(joinInput);
      setJoinInput('');
      setFeedback(`Switched to "${joined.householdName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join household.');
    } finally {
      setJoiningCode(false);
    }
  };

  const handleRemoveMember = async (memberUid: string, displayName: string) => {
    setRemovingUid(memberUid);
    setError(null);
    setFeedback(null);
    try {
      await removeHouseholdMember(memberUid);
      setFeedback(`Removed ${displayName} from this household.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove member.');
    } finally {
      setRemovingUid(null);
    }
  };

  const handleLeaveHousehold = async () => {
    setLeaving(true);
    setError(null);
    setFeedback(null);
    try {
      await leaveCurrentHousehold();
      setFeedback('Created your own personal household.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to leave household.');
    } finally {
      setLeaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Family Household Sharing
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Share your live recipes, pantry stock, and weekly meal schedule.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            aria-label="Close household modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
              {feedback}
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {error}
            </div>
          )}

          {household && (
            <>
              {/* Household Name */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="household-name-input"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Household Kitchen Name
                  </label>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {householdMembers.length}{' '}
                    {householdMembers.length === 1 ? 'member' : 'members'}
                  </span>
                </div>
                {isOwner ? (
                  <form onSubmit={(e) => void handleRename(e)} className="flex gap-2">
                    <input
                      id="household-name-input"
                      type="text"
                      maxLength={80}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                    />
                    <button
                      type="submit"
                      disabled={
                        savingName ||
                        !nameDraft.trim() ||
                        nameDraft.trim() === household.name
                      }
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {savingName ? 'Saving...' : 'Save Name'}
                    </button>
                  </form>
                ) : (
                  <p className="text-base font-display font-bold text-slate-900">
                    {household.name}
                  </p>
                )}
              </div>

              {/* Invite Code & Shareable Link */}
              <div className="pt-5 border-t border-slate-200 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Invite Family Members
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Share this invite link or code. Family members sign in with their own Google account and open links directly in Safari or Chrome.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5 flex items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="min-w-0">
                      <span className="block text-[11px] text-slate-500">Invite Code</span>
                      <span className="font-mono text-sm font-bold tracking-wider text-slate-900 tabular-nums">
                        {household.inviteCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy('code', household.inviteCode)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedType === 'code' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <div className="sm:col-span-7 flex items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="min-w-0">
                      <span className="block text-[11px] text-slate-500">Invite Link</span>
                      <span className="block text-xs text-slate-700 truncate">
                        {inviteLink}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy('link', inviteLink)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedType === 'link' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          Copy Link
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isOwner && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {!confirmRotate ? (
                      <button
                        type="button"
                        onClick={() => setConfirmRotate(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Generate new invite code
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-amber-800 font-medium">
                          Deactivate old code and create a new one?
                        </span>
                        <button
                          type="button"
                          disabled={rotatingCode}
                          onClick={() => void handleRegenerateCode()}
                          className="px-2.5 py-1 font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          {rotatingCode ? 'Updating...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRotate(false)}
                          className="px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Members List */}
              <div className="pt-5 border-t border-slate-200 space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Household Members ({householdMembers.length})
                </h3>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {householdMembers.map((member) => {
                    const isSelf = member.uid === user.uid;
                    return (
                      <li
                        key={member.uid}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {member.displayName}
                            {isSelf ? ' (You)' : ''}
                          </p>
                          <p className="text-xs text-slate-500">
                            {member.role === 'owner' ? 'Household Owner' : 'Family Member'}
                          </p>
                        </div>

                        {isOwner && !isSelf && (
                          <button
                            type="button"
                            disabled={removingUid === member.uid}
                            onClick={() =>
                              void handleRemoveMember(member.uid, member.displayName)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {removingUid === member.uid ? 'Removing...' : 'Remove'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}

          {/* Join Another Household */}
          <div className="pt-5 border-t border-slate-200 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Join a Family Household
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Received an invite code or link from a family member? Paste it below to switch to their shared kitchen.
              </p>
            </div>

            <form onSubmit={(e) => void handleJoinByInput(e)} className="flex gap-2">
              <input
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                placeholder="Enter invite code or paste invite link..."
                className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
              />
              <button
                type="submit"
                disabled={joiningCode || !joinInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {joiningCode ? 'Joining...' : 'Join'}
              </button>
            </form>

            {household && !isOwner && (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={leaving}
                  onClick={() => void handleLeaveHousehold()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {leaving
                    ? 'Leaving household...'
                    : 'Leave this household and start my own kitchen'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
