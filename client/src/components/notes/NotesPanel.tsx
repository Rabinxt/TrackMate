import type { Note } from '@trackmate/shared';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Textarea } from '@/components/ui/field';
import { useAllNotes, useNoteMutations } from '@/hooks/usePlanning';
import { useConfirm, useNotify, useToast } from '@/components/ui/feedback';
import { Card, EmptyState, LoadingRows } from '@/components/ui/primitives';
import { NotebookPen } from 'lucide-react';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { Markdown } from '@/utils/markdown';

function NoteForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
  idPrefix,
}: {
  initial: { title: string; content: string };
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (v: { title: string; content: string }) => void;
  onCancel?: () => void;
  idPrefix: string;
}) {
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content);
  const errors = fieldErrors(error);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({ title, content });
  };
  return (
    <form onSubmit={submit} className="space-y-2" noValidate>
      <Field label="Title (optional)" htmlFor={`${idPrefix}-title`} error={errors.title}>
        <Input
          id={`${idPrefix}-title`}
          value={title}
          maxLength={160}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="Note" htmlFor={`${idPrefix}-content`} error={errors.content}>
        <Textarea
          id={`${idPrefix}-content`}
          value={content}
          maxLength={20_000}
          placeholder="Markdown works: **bold**, - lists, `code`, [links](https://…)"
          onChange={(e) => setContent(e.target.value)}
        />
      </Field>
      {!Object.keys(errors).length && <FormError message={error ? errorMessage(error) : null} />}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !content.trim()}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function NoteItem({
  note,
  trackerId,
  trackerTitle,
}: {
  note: Note;
  trackerId: string;
  /** Shown on the Notes page, where notes from every tracker are listed. */
  trackerTitle?: string;
}) {
  const { update, remove } = useNoteMutations(trackerId);
  const [editing, setEditing] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const notify = useNotify();
  if (editing)
    return (
      <li className="rounded-md border bg-card p-3">
        <NoteForm
          idPrefix={`note-${note.id}`}
          initial={{ title: note.title, content: note.content }}
          submitLabel="Save"
          pending={update.isPending}
          error={update.error}
          onCancel={() => setEditing(false)}
          onSubmit={(v) =>
            update.mutate(
              { id: note.id, ...v },
              {
                onSuccess: () => {
                  setEditing(false);
                  toast({ title: 'Note saved' });
                },
              },
            )
          }
        />
      </li>
    );
  return (
    <li
      className="space-y-2 rounded-md border bg-card p-3"
      aria-label={`Note ${note.title || note.id}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          {note.title && <h3 className="text-lg font-bold">{note.title}</h3>}
          <p className="text-xs text-muted-foreground">
            {note.author.name} · {new Date(note.updatedAt).toLocaleString()}
            {trackerTitle && (
              <>
                {' · '}
                <Link
                  to={`/app/trackers/${note.trackerId}/notes`}
                  className="text-primary underline underline-offset-2"
                >
                  {trackerTitle}
                </Link>
              </>
            )}
          </p>
        </div>
        {note.mine && (
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              aria-label="Edit note"
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Delete note"
              disabled={remove.isPending}
              onClick={async () => {
                if (
                  await confirm({
                    title: 'Delete this note?',
                    description: 'This cannot be undone.',
                    confirmLabel: 'Delete',
                    destructive: true,
                  })
                )
                  void notify(remove.mutateAsync(note.id), 'Note deleted');
              }}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      <Markdown source={note.content} />
      <FormError message={remove.error ? errorMessage(remove.error) : null} />
    </li>
  );
}

/** Notes for one tracker. Everyone can read; editors write; only the author edits or deletes. */
export function NotesPanel({ trackerId, canEdit }: { trackerId: string; canEdit: boolean }) {
  const notes = useAllNotes({ trackerId });
  const { create } = useNoteMutations(trackerId);
  const toast = useToast();
  const [formKey, setFormKey] = useState(0);
  const items = notes.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section aria-label="Notes" className="space-y-3">
      {canEdit && (
        <Card className="p-3">
          <NoteForm
            key={formKey}
            idPrefix="new-note"
            initial={{ title: '', content: '' }}
            submitLabel="Add note"
            pending={create.isPending}
            error={create.error}
            onSubmit={(v) =>
              create.mutate(v, {
                onSuccess: () => {
                  setFormKey((k) => k + 1);
                  toast({ title: 'Note added' });
                },
              })
            }
          />
        </Card>
      )}
      {notes.isPending ? (
        <LoadingRows label="Loading notes" />
      ) : notes.isError ? (
        <FormError message={errorMessage(notes.error)} />
      ) : items.length === 0 ? (
        <EmptyState icon={<NotebookPen />} title="No notes yet">
          Keep what you learn, links and decisions next to the plan.
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((n) => (
              <NoteItem key={n.id} note={n} trackerId={trackerId} />
            ))}
          </ul>
          {notes.hasNextPage && (
            <Button
              variant="outline"
              size="sm"
              disabled={notes.isFetchingNextPage}
              onClick={() => void notes.fetchNextPage()}
            >
              {notes.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
