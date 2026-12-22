import React, { useMemo } from 'react';
import { Check } from 'lucide-react';

interface MarkdownPreviewProps {
  content: string;
  emptyLabel: string;
  onToggleCheckbox: (lineIndex: number) => void;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="px-1.5 py-0.5 rounded bg-card border border-line text-[12px] font-mono text-accent-ink"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-ink">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  content,
  emptyLabel,
  onToggleCheckbox,
}) => {
  const blocks = useMemo(() => {
    const lines = content.split('\n');
    const result: Array<
      | { kind: 'code'; lang: string; code: string; startLine: number }
      | { kind: 'heading'; level: number; text: string; line: number }
      | { kind: 'checkbox'; checked: boolean; text: string; line: number }
      | { kind: 'bullet'; text: string; line: number }
      | { kind: 'text'; text: string; line: number }
      | { kind: 'spacer'; line: number }
    > = [];

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim().startsWith('```')) {
        const lang = line.trim().slice(3).trim();
        const startLine = i;
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        result.push({ kind: 'code', lang, code: codeLines.join('\n'), startLine });
        i += 1;
        continue;
      }
      const hMatch = /^(#{1,3})\s+(.*)$/.exec(line);
      if (hMatch) {
        result.push({ kind: 'heading', level: hMatch[1].length, text: hMatch[2], line: i });
      } else {
        const cbMatch = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
        if (cbMatch) {
          result.push({
            kind: 'checkbox',
            checked: cbMatch[1].toLowerCase() === 'x',
            text: cbMatch[2],
            line: i,
          });
        } else {
          const bMatch = /^\s*[-*•]\s+(.*)$/.exec(line);
          if (bMatch) {
            result.push({ kind: 'bullet', text: bMatch[1], line: i });
          } else if (!line.trim()) {
            result.push({ kind: 'spacer', line: i });
          } else {
            result.push({ kind: 'text', text: line, line: i });
          }
        }
      }
      i += 1;
    }
    return result;
  }, [content]);

  if (!content.trim()) {
    return <p className="text-[13px] text-muted italic py-2">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-1.5 text-[13.5px] leading-6 text-ink">
      {blocks.map((block) => {
        if (block.kind === 'spacer') return <div key={`sp-${block.line}`} className="h-2" />;
        if (block.kind === 'code') {
          return (
            <pre
              key={`code-${block.startLine}`}
              className="my-2 p-3 rounded-xl bg-card border border-line overflow-x-auto text-[12px] leading-5 font-mono text-ink"
            >
              {block.lang && (
                <div className="text-[10px] uppercase tracking-wider text-muted mb-1.5">{block.lang}</div>
              )}
              <code>{block.code}</code>
            </pre>
          );
        }
        if (block.kind === 'heading') {
          const cls =
            block.level === 1
              ? 'text-xl font-semibold mt-3 mb-1'
              : block.level === 2
                ? 'text-base font-semibold mt-2.5 mb-0.5'
                : 'text-sm font-semibold mt-2 text-ink';
          return (
            <div key={`h-${block.line}`} className={cls}>
              {renderInline(block.text, `h-${block.line}`)}
            </div>
          );
        }
        if (block.kind === 'checkbox') {
          return (
            <label
              key={`cb-${block.line}`}
              className="flex items-start gap-2.5 py-0.5 cursor-pointer select-none"
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={block.checked}
                onClick={() => onToggleCheckbox(block.line)}
                className={`mt-1 w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition-colors ${
                  block.checked
                    ? 'bg-accent border-accent text-canvas'
                    : 'bg-card border-line hover:border-accent/60'
                }`}
              >
                {block.checked && <Check className="w-3 h-3" strokeWidth={3} />}
              </button>
              <span className={block.checked ? 'line-through text-muted' : 'text-ink'}>
                {renderInline(block.text, `cb-${block.line}`)}
              </span>
            </label>
          );
        }
        if (block.kind === 'bullet') {
          return (
            <div key={`b-${block.line}`} className="flex items-start gap-2 pl-1">
              <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-accent-ink/70 shrink-0" />
              <span className="flex-1">{renderInline(block.text, `b-${block.line}`)}</span>
            </div>
          );
        }
        return <p key={`t-${block.line}`}>{renderInline(block.text, `t-${block.line}`)}</p>;
      })}
    </div>
  );
};
