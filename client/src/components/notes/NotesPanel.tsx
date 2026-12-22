import type { Note } from '@trackmate/shared';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { useNoteMutations, useNotes } from '@/hooks/usePlanning';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { Markdown } from '@/utils/markdown';

const textareaClass =
  'min-h-24 w-full rounded-md border bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring';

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
        <textarea
          id={`${idPrefix}-content`}
          className={textareaClass}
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

function NoteItem({ note, trackerId }: { note: Note; trackerId: string }) {
  const { update, remove } = useNoteMutations(trackerId);
  const [editing, setEditing] = useState(false);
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
            update.mutate({ id: note.id, ...v }, { onSuccess: () => setEditing(false) })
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
          {note.title && <h3 className="font-medium">{note.title}</h3>}
          <p className="text-xs text-muted-foreground">
            {note.author.name} · {new Date(note.updatedAt).toLocaleString()}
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
              onClick={() => {
                if (window.confirm('Delete this note?')) remove.mutate(note.id);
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
  const notes = useNotes(trackerId);
  const { create } = useNoteMutations(trackerId);
  const [formKey, setFormKey] = useState(0);
  return (
    <section aria-label="Notes" className="space-y-3">
      <h2 className="font-medium">Notes</h2>
      {canEdit && (
        <div className="rounded-md border bg-card p-3">
          <NoteForm
            key={formKey}
            idPrefix="new-note"
            initial={{ title: '', content: '' }}
            submitLabel="Add note"
            pending={create.isPending}
            error={create.error}
            onSubmit={(v) => create.mutate(v, { onSuccess: () => setFormKey((k) => k + 1) })}
          />
        </div>
      )}
      {notes.isPending ? (
        <p className="text-sm text-muted-foreground">Loading notes…</p>
      ) : notes.isError ? (
        <FormError message={errorMessage(notes.error)} />
      ) : notes.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {notes.data.map((n) => (
            <NoteItem key={n.id} note={n} trackerId={trackerId} />
          ))}
        </ul>
      )}
    </section>
  );
}
