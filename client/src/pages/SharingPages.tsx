/** Phase 9 pages: accepting an invitation link, and "Shared with me" (inbox + shared trackers). */
import type { Invitation } from '@trackmate/shared';
import { useQuery } from '@tanstack/react-query';
import { Inbox, Users } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { TrackerCard } from '@/components/trackers/TrackerCard';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/feedback';
import { FormError } from '@/components/ui/field';
import { Card, EmptyState, LoadingRows, PageHeader, Skeleton } from '@/components/ui/primitives';
import { useMe } from '@/hooks/useAuth';
import { useInvitationResponse, useMyInvitations } from '@/hooks/useSharing';
import { useTrackers } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';
import { ApiError } from '@/services/api/client';
import { sharingApi } from '@/services/api/sharing';

const ROLE_TEXT = { editor: 'edit it with them', viewer: 'view it' } as const;

export function InvitePage() {
  const { token = '' } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const preview = useQuery({
    queryKey: ['invite', token, !!me.data],
    queryFn: () => sharingApi.preview(token),
    retry: false,
  });
  const { acceptToken } = useInvitationResponse();
  const here = `/invite/${token}`;

  let body;
  if (preview.isPending || me.isPending) body = <Skeleton className="h-40" />;
  else if (preview.isError) {
    const gone = preview.error instanceof ApiError && preview.error.status === 404;
    body = (
      <EmptyState
        title={gone ? 'This invitation is not available' : 'Could not load this invitation'}
      >
        {gone
          ? 'The link may be wrong, or it was revoked. Ask for a new one.'
          : errorMessage(preview.error)}
      </EmptyState>
    );
  } else {
    const p = preview.data;
    const open = p.status === 'pending';
    body = (
      <Card className="space-y-4 p-6">
        <p className="text-sm text-muted-foreground">{p.invitedBy} invited you to</p>
        <h1 className="text-2xl font-semibold tracking-tight">{p.trackerTitle}</h1>
        <p>
          You'll be able to {ROLE_TEXT[p.role]}.{' '}
          {open && `The invitation expires on ${new Date(p.expiresAt).toLocaleDateString()}.`}
        </p>
        {p.alreadyMember ? (
          <p className="text-sm">You're already a member.</p>
        ) : !open ? (
          <FormError
            message={
              p.status === 'expired'
                ? 'This invitation has expired. Ask for a new one.'
                : 'This invitation was already used or revoked.'
            }
          />
        ) : null}
        <FormError message={acceptToken.error ? errorMessage(acceptToken.error) : null} />
        <div className="flex flex-wrap gap-2">
          {!me.data ? (
            <>
              <Button asChild>
                <Link to="/login" state={{ from: here }}>
                  Log in to accept
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/register" state={{ from: here }}>
                  Create an account
                </Link>
              </Button>
            </>
          ) : p.alreadyMember ? (
            <Button asChild>
              <Link to="/app/shared">Go to shared trackers</Link>
            </Button>
          ) : open ? (
            <Button
              disabled={acceptToken.isPending}
              onClick={() =>
                acceptToken.mutate(token, {
                  onSuccess: (r) => {
                    toast({ title: `You joined "${p.trackerTitle}"` });
                    navigate(`/app/trackers/${r.trackerId}`, { replace: true });
                  },
                })
              }
            >
              Accept invitation
            </Button>
          ) : null}
        </div>
      </Card>
    );
  }
  return <div className="mx-auto max-w-lg px-4 py-12">{body}</div>;
}

function InvitationRow({ i }: { i: Invitation }) {
  const { respond } = useInvitationResponse();
  const toast = useToast();
  const navigate = useNavigate();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{i.invitedBy.name}</span> invited you to{' '}
        <span className="font-medium">{i.trackerTitle}</span> as{' '}
        {i.role === 'editor' ? 'an editor' : 'a viewer'}
      </span>
      <Button
        size="sm"
        disabled={respond.isPending}
        onClick={() =>
          respond.mutate(
            { id: i.id, accept: true },
            {
              onSuccess: (r) => {
                toast({ title: `You joined "${i.trackerTitle}"` });
                navigate(`/app/trackers/${r.trackerId}`);
              },
            },
          )
        }
      >
        Accept
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={respond.isPending}
        onClick={() =>
          respond.mutate(
            { id: i.id, accept: false },
            { onSuccess: () => toast({ title: 'Invitation declined' }) },
          )
        }
      >
        Decline
      </Button>
      {respond.error != null && <FormError message={errorMessage(respond.error)} />}
    </li>
  );
}

export function SharedPage() {
  const inbox = useMyInvitations();
  const trackers = useTrackers({ scope: 'shared' });
  return (
    <div className="space-y-8">
      <PageHeader title="Shared with me" description="Trackers other people invited you to." />
      {inbox.data && inbox.data.length > 0 && (
        <section aria-label="Invitations" className="space-y-2">
          <h2 className="flex items-center gap-2 font-medium">
            <Inbox className="size-4" aria-hidden /> Invitations
          </h2>
          <Card>
            <ul className="divide-y">
              {inbox.data.map((i) => (
                <InvitationRow key={i.id} i={i} />
              ))}
            </ul>
          </Card>
        </section>
      )}
      <FormError message={inbox.isError ? errorMessage(inbox.error) : null} />
      <section aria-label="Shared trackers" className="space-y-2">
        <h2 className="font-medium">Trackers</h2>
        {trackers.isPending ? (
          <LoadingRows label="Loading shared trackers" />
        ) : trackers.isError ? (
          <FormError message={errorMessage(trackers.error)} />
        ) : trackers.data.length === 0 ? (
          <EmptyState icon={<Users />} title="Nothing shared with you yet">
            When someone invites you to a tracker, it appears here.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {trackers.data.map((t) => (
              <li key={t.id}>
                <TrackerCard tracker={t} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
