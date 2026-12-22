/**
 * Minimal, safe markdown for notes: headings, paragraphs, lists, fenced code, **bold**, *italic*,
 * `code` and [links](https://…). It builds React elements only (never HTML strings), so note text
 * can't inject markup; links are limited to http(s) and open with rel="noopener noreferrer".
 * Deliberately small instead of a new dependency (CLAUDE.md rule 11); Phase 6 may revisit.
 */
import type { ReactNode } from 'react';

const SAFE_URL = /^https?:\/\/[^\s]+$/i;
const INLINE = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[2] !== undefined) out.push(<strong key={k}>{m[2]}</strong>);
    else if (m[3] !== undefined) out.push(<em key={k}>{m[3]}</em>);
    else if (m[4] !== undefined)
      out.push(
        <code key={k} className="rounded bg-muted px-1 text-[0.9em]">
          {m[4]}
        </code>,
      );
    else if (m[5] !== undefined && m[6] !== undefined && SAFE_URL.test(m[6]))
      out.push(
        <a key={k} href={m[6]} target="_blank" rel="noopener noreferrer" className="underline">
          {m[5]}
        </a>,
      );
    else out.push(m[0]); // unsafe link target: shown as plain text
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const k = `b${i}`;
    if (line.startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith('```')) code.push(lines[i++]!);
      i++; // closing fence
      blocks.push(
        <pre key={k} className="overflow-x-auto rounded bg-muted p-2 text-xs">
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const cls = level === 1 ? 'text-base font-semibold' : 'text-sm font-semibold';
      const content = inline(heading[2]!, k);
      blocks.push(
        level === 1 ? (
          <h4 key={k} className={cls}>
            {content}
          </h4>
        ) : (
          <h5 key={k} className={cls}>
            {content}
          </h5>
        ),
      );
      i++;
      continue;
    }
    const isBullet = (l: string) => /^\s*[-*]\s+/.test(l);
    const isNumbered = (l: string) => /^\s*\d+[.)]\s+/.test(l);
    if (isBullet(line) || isNumbered(line)) {
      const numbered = isNumbered(line);
      const items: ReactNode[] = [];
      while (i < lines.length && (numbered ? isNumbered(lines[i]!) : isBullet(lines[i]!))) {
        const text = lines[i]!.replace(numbered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/, '');
        items.push(<li key={`${k}-${i}`}>{inline(text, `${k}-${i}`)}</li>);
        i++;
      }
      blocks.push(
        numbered ? (
          <ol key={k} className="list-decimal pl-5">
            {items}
          </ol>
        ) : (
          <ul key={k} className="list-disc pl-5">
            {items}
          </ul>
        ),
      );
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,3}\s|```|\s*[-*]\s|\s*\d+[.)]\s)/.test(lines[i]!)
    )
      para.push(lines[i++]!);
    blocks.push(
      <p key={k} className="whitespace-pre-wrap">
        {inline(para.join('\n'), k)}
      </p>,
    );
  }
  return <div className="space-y-2 text-sm">{blocks}</div>;
}
