/**
 * Members and sharing for one tracker (Phase 9). Everyone sees who is in it; the owner invites
 * (single-use link or by username), changes roles, removes members and transfers ownership;
 * other members can leave. Every action asks for confirmation when it takes access away.
 */
import type { InviteRole, Member } from '@trackmate/shared';
import { Copy, Crown, Link2, LogOut, UserPlus, UserX } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useConfirm, useNotify, useToast } from '@/components/ui/feedback';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { Badge, Card, LoadingRows } from '@/components/ui/primitives';
import { useMembers, useSharingMutations, useTrackerInvitations } from '@/hooks/useSharing';
import { errorMessage, fieldErrors } from '@/lib/errors';

const ROLE_HELP: Record<InviteRole, string> = {
  editor: 'Can add and complete tasks, check in habits, log entries and write notes.',
  viewer: 'Can see everything but change nothing.',
};

function InviteForm({ trackerId }: { trackerId: string }) {
  const { invite } = useSharingMutations(trackerId);
  const toast = useToast();
  const [role, setRole] = useState<InviteRole>('editor');
  const [username, setUsername] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const err = fieldErrors(invite.error);

  const byUsername = (e: FormEvent) => {
    e.preventDefault();
    invite.mutate(
      { role, username: username.trim().replace(/^@/, '').toLowerCase() },
      {
        onSuccess: (r) => {
          setUsername('');
          toast({
            title: `Invitation sent to @${r.invitation.invitee?.username ?? ''}`,
            description: 'They will see it under Shared with me.',
          });
        },
      },
    );
  };
  const makeLink = () => invite.mutate({ role }, { onSuccess: (r) => setLink(r.url) });

  return (
    <Card className="space-y-4 p-4">
      <h3 className="flex items-center gap-2 font-medium">
        <UserPlus className="size-4" aria-hidden /> Invite people
      </h3>
      <Field label="They can" htmlFor="invite-role">
        <Select
          id="invite-role"
          value={role}
          onChange={(e) => setRole(e.target.value as InviteRole)}
          className="sm:w-60"
        >
          <option value="editor">Edit (editor)</option>
          <option value="viewer">View only (viewer)</option>
        </Select>
      </Field>
      <p className="text-xs text-muted-foreground">{ROLE_HELP[role]}</p>
      <form onSubmit={byUsername} className="flex flex-wrap items-end gap-2" noValidate>
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <Field label="By username" htmlFor="invite-username" error={err.username}>
            <Input
              id="invite-username"
              value={username}
              placeholder="@username"
              autoComplete="off"
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
        </div>
        <Button type="submit" disabled={invite.isPending || username.trim().length < 3}>
          Send invitation
        </Button>
      </form>
      <div className="space-y-2 border-t pt-4">
        <Button variant="outline" onClick={makeLink} disabled={invite.isPending}>
          <Link2 /> Create a single-use link
        </Button>
        {link && (
          <div className="space-y-1">
            <label htmlFor="invite-link" className="text-sm font-medium">
              Share this link (shown once; it works for one person and expires in 7 days)
            </label>
            <div className="flex gap-2">
              <Input
                id="invite-link"
                value={link}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="outline"
                aria-label="Copy link"
                onClick={() =>
                  navigator.clipboard?.writeText(link).then(
                    () => toast({ title: 'Link copied' }),
                    () => toast({ title: 'Copy the link from the box', variant: 'info' }),
                  )
                }
              >
                <Copy />
              </Button>
            </div>
          </div>
        )}
      </div>
      {!Object.keys(err).length && (
        <FormError message={invite.error ? errorMessage(invite.error) : null} />
      )}
    </Card>
  );
}

function PendingInvitations({ trackerId }: { trackerId: string }) {
  const list = useTrackerInvitations(trackerId, true);
  const { revoke } = useSharingMutations(trackerId);
  const notify = useNotify();
  const confirm = useConfirm();
  const open = (list.data ?? []).filter((i) => i.status === 'pending');
  if (list.isPending || !open.length) return null;
  return (
    <Card className="space-y-2 p-4" role="region" aria-label="Open invitations">
      <h3 className="text-lg font-bold">Open invitations</h3>
      <ul className="divide-y text-sm">
        {open.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1">
              {i.invitee ? `@${i.invitee.username}` : 'Link'} · {i.role} · expires{' '}
              {new Date(i.expiresAt).toLocaleDateString()}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={revoke.isPending}
              onClick={async () => {
                if (
                  await confirm({
                    title: 'Revoke this invitation?',
                    description: 'The link or invitation stops working.',
                    confirmLabel: 'Revoke',
                  })
                )
                  void notify(revoke.mutateAsync(i.id), 'Invitation revoked');
              }}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
      <FormError message={revoke.error ? errorMessage(revoke.error) : null} />
    </Card>
  );
}

function MemberRow({ m, trackerId, isOwner }: { m: Member; trackerId: string; isOwner: boolean }) {
  const { setRole, remove, transfer } = useSharingMutations(trackerId);
  const notify = useNotify();
  const confirm = useConfirm();
  const busy = setRole.isPending || remove.isPending || transfer.isPending;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{m.name}</span>{' '}
        <span className="text-muted-foreground">@{m.username}</span>
        {m.isMe && <span className="text-muted-foreground"> (you)</span>}
      </span>
      {m.role === 'owner' ? (
        <Badge variant="primary">
          <Crown className="size-3" aria-hidden /> Owner
        </Badge>
      ) : isOwner ? (
        <>
          <label htmlFor={`role-${m.userId}`} className="sr-only">
            Role of {m.name}
          </label>
          <Select
            id={`role-${m.userId}`}
            className="h-8 w-32"
            value={m.role}
            disabled={busy}
            onChange={(e) =>
              void notify(
                setRole.mutateAsync({ userId: m.userId, role: e.target.value as InviteRole }),
                `${m.name} is now ${e.target.value === 'editor' ? 'an editor' : 'a viewer'}`,
              )
            }
          >
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </Select>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (
                await confirm({
                  title: `Make ${m.name} the owner?`,
                  description:
                    'They get full control, including deleting the tracker. You become an editor.',
                  confirmLabel: 'Transfer ownership',
                })
              )
                void notify(transfer.mutateAsync(m.userId), `${m.name} now owns this tracker`);
            }}
          >
            <Crown /> Make owner
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${m.name}`}
            disabled={busy}
            onClick={async () => {
              if (
                await confirm({
                  title: `Remove ${m.name}?`,
                  description:
                    'They lose access. Their check-ins, entries and notes stay in the tracker.',
                  confirmLabel: 'Remove',
                  destructive: true,
                })
              )
                // The row unmounts once the list refreshes; the toast still shows.
                void notify(remove.mutateAsync(m.userId), `${m.name} was removed`);
            }}
          >
            <UserX />
          </Button>
        </>
      ) : (
        <Badge>{m.role === 'editor' ? 'Editor' : 'Viewer'}</Badge>
      )}
      <FormError message={errorMessage(setRole.error ?? remove.error ?? transfer.error)} />
    </li>
  );
}

export function MembersPanel({
  trackerId,
  title,
  role,
}: {
  trackerId: string;
  title: string;
  role: Member['role'];
}) {
  const members = useMembers(trackerId);
  const { leave } = useSharingMutations(trackerId);
  const notify = useNotify();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const isOwner = role === 'owner';
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <section aria-label="Members" className="space-y-3">
        <h2 className="text-xl font-extrabold">Members</h2>
        <Card className="px-4">
          {members.isPending ? (
            <div className="py-4">
              <LoadingRows label="Loading members" rows={2} />
            </div>
          ) : members.isError ? (
            <div className="py-4">
              <FormError message={errorMessage(members.error)} />
            </div>
          ) : (
            <ul className="divide-y">
              {members.data.map((m) => (
                <MemberRow key={m.userId} m={m} trackerId={trackerId} isOwner={isOwner} />
              ))}
            </ul>
          )}
        </Card>
        {members.data?.length === 1 && isOwner && (
          <p className="text-sm text-muted-foreground">
            Only you so far. Invite someone to work on this together.
          </p>
        )}
        {!isOwner && (
          <Button
            variant="outline"
            disabled={leave.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: `Leave "${title}"?`,
                  description: 'You lose access until someone invites you again.',
                  confirmLabel: 'Leave',
                  destructive: true,
                })
              )
                void notify(leave.mutateAsync(), `You left "${title}"`).then(
                  () => navigate('/app/shared', { replace: true }),
                  () => undefined,
                );
            }}
          >
            <LogOut /> Leave tracker
          </Button>
        )}
        <FormError message={leave.error ? errorMessage(leave.error) : null} />
      </section>
      {isOwner && (
        <div className="space-y-4">
          <InviteForm trackerId={trackerId} />
          <PendingInvitations trackerId={trackerId} />
        </div>
      )}
    </div>
  );
}
