// src/components/common/AuditDiffDetails.tsx
import React from 'react';

interface AuditDiffDetailsProps {
  details?: string | null;
  className?: string;
}

const stripQuotesAndTrailingPunct = (raw: string): string => {
  let s = raw.trim();
  if (s.endsWith('.') && !/\d\.$/.test(s)) {
    s = s.slice(0, -1).trim();
  }
  return s.replace(/^["']+|["']+$/g, '').trim();
};

/**
 * Splits diff strings by `;`, `\n`, or `,` without breaking:
 * - numeric thousands separators like `₱1,200`
 * - bracketed lists `[a, b]`
 * - quoted strings `"a, b"`
 */
const splitDiffSegments = (input: string): string[] => {
  const result: string[] = [];
  let current = '';
  let inQuotes: '"' | "'" | null = null;
  let bracketDepth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const prev = i > 0 ? input[i - 1] : '';
    const next = i + 1 < input.length ? input[i + 1] : '';

    if ((ch === '"' || ch === "'") && prev !== '\\') {
      if (inQuotes === ch) {
        inQuotes = null;
      } else if (!inQuotes) {
        inQuotes = ch;
      }
      current += ch;
      continue;
    }

    if (!inQuotes) {
      if (ch === '[') bracketDepth++;
      else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    }

    if (!inQuotes && bracketDepth === 0) {
      if (ch === ';' || ch === '\n') {
        const trimmed = current.trim();
        if (trimmed) result.push(trimmed);
        current = '';
        continue;
      }
      if (ch === ',') {
        const isNumericComma = /\d/.test(prev) && /\d/.test(next);
        if (!isNumericComma) {
          const trimmed = current.trim();
          if (trimmed) result.push(trimmed);
          current = '';
          continue;
        }
      }
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail) result.push(tail);
  return result;
};

interface ParsedDiff {
  label: string;
  beforeVal: string;
  afterVal: string;
}

const parseSingleDiffSegment = (segment: string): ParsedDiff | null => {
  // Format 1: ASCII `->` or Unicode `→`
  const arrowToken = segment.includes('->')
    ? '->'
    : segment.includes('→')
      ? '→'
      : null;

  if (arrowToken) {
    const arrowIdx = segment.indexOf(arrowToken);
    const colonIdx = segment.indexOf(':');
    let label = '';
    let rest = segment;

    if (colonIdx > -1 && colonIdx < arrowIdx) {
      label = segment.substring(0, colonIdx).trim();
      rest = segment.substring(colonIdx + 1).trim();
    }

    const splitIdx = rest.indexOf(arrowToken);
    const beforeRaw = rest.slice(0, splitIdx);
    const afterRaw = rest.slice(splitIdx + arrowToken.length);

    return {
      label,
      beforeVal: stripQuotesAndTrailingPunct(beforeRaw),
      afterVal: stripQuotesAndTrailingPunct(afterRaw),
    };
  }

  // Format 2: `Field changed from X to Y`
  if (/changed from\s+/i.test(segment)) {
    const match = segment.match(/^(.*?)\s*changed from\s+(.+?)\s+to\s+(.+)$/i);
    if (match) {
      return {
        label: match[1].trim().replace(/:$/, ''),
        beforeVal: stripQuotesAndTrailingPunct(match[2]),
        afterVal: stripQuotesAndTrailingPunct(match[3]),
      };
    }
  }

  // Format 3: `... from "X" to "Y"`
  if (/\bfrom\s+["'].+?["']\s+to\s+["'].+?["']/i.test(segment)) {
    const match = segment.match(
      /^(.*?)\bfrom\s+(["'].+?["'])\s+to\s+(["'].+?["'])\.?$/i
    );
    if (match) {
      return {
        label: match[1].trim().replace(/:$/, ''),
        beforeVal: stripQuotesAndTrailingPunct(match[2]),
        afterVal: stripQuotesAndTrailingPunct(match[3]),
      };
    }
  }

  return null;
};

const renderHighlightedPlainText = (text: string): React.ReactNode => {
  // Highlight Peso amounts (₱1,250.00) and quoted strings ("Item") safely in JSX
  const tokenRegex = /(₱[0-9,]+(?:\.[0-9]{1,2})?|"[^"\n]{1,80}")/g;
  const parts = text.split(tokenRegex);

  if (parts.length <= 1) return text;

  return parts.map((chunk, idx) => {
    if (!chunk) return null;
    if (chunk.startsWith('₱')) {
      return (
        <span
          key={idx}
          className="inline-block font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1 py-0.5 rounded mx-0.5"
        >
          {chunk}
        </span>
      );
    }
    if (chunk.startsWith('"') && chunk.endsWith('"')) {
      return (
        <span
          key={idx}
          className="font-semibold text-slate-900 dark:text-slate-100"
        >
          {chunk}
        </span>
      );
    }
    return <React.Fragment key={idx}>{chunk}</React.Fragment>;
  });
};

const DiffPill: React.FC<{ diff: ParsedDiff }> = ({ diff }) => (
  <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs shadow-2xs max-w-full">
    {diff.label && (
      <span className="font-semibold text-slate-600 dark:text-slate-300 text-[11px] uppercase tracking-wider">
        {diff.label}:
      </span>
    )}
    <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 font-mono text-[11px] line-through font-medium break-all">
      {diff.beforeVal || 'None'}
    </span>
    <span className="text-slate-400 font-bold text-xs" aria-hidden="true">
      ➜
    </span>
    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-mono text-[11px] font-bold break-all">
      {diff.afterVal || 'None'}
    </span>
  </div>
);

export const AuditDiffDetails: React.FC<AuditDiffDetailsProps> = ({
  details,
  className = '',
}) => {
  if (!details || !details.trim()) {
    return (
      <span className={`text-slate-400 italic ${className}`}>
        System action executed.
      </span>
    );
  }

  // 1. Rich visual formatting for Voided Cash Transactions
  if (details.includes('Voided cash transaction') && details.includes('Reason:')) {
    const voidMatch = details.match(
      /Voided cash transaction\s*#?([A-Za-z0-9]*)\s*by\s*([^•—.]+)/i
    );
    const activityMatch = details.match(/Activity:\s*"([^"]+)"/i);
    const amountMatch = details.match(/\(₱([0-9,.]+)\)/);
    const reasonMatch = details.match(/Reason:\s*(.+)$/i);

    if (voidMatch || activityMatch || reasonMatch) {
      const txId = voidMatch?.[1]?.trim() || '';
      const actor = voidMatch?.[2]?.trim() || '';
      const activity = activityMatch?.[1]?.trim() || '';
      const amount = amountMatch?.[1]?.trim() || '';
      const reason = reasonMatch?.[1]?.trim() || '';

      return (
        <div className={`space-y-1.5 py-0.5 text-left ${className}`}>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Voided transaction
            </span>
            {txId && (
              <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300">
                #{txId}
              </span>
            )}
            {actor && (
              <span className="text-slate-500 text-[11px]">
                by{' '}
                <strong className="text-slate-700 dark:text-slate-300">
                  {actor}
                </strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {activity && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500/80">
                  Activity:
                </span>
                <span className="font-semibold">{activity}</span>
              </div>
            )}

            {amount && (
              <div
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs font-mono font-bold line-through"
                title="Voided Amount"
              >
                ₱{amount}
              </div>
            )}

            {reason && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500/80">
                  Reason:
                </span>
                <span className="font-medium">{reason}</span>
              </div>
            )}
          </div>
        </div>
      );
    }
  }

  // 2. Check for Before -> After diffs (`->`, `→`, `changed from`, `from "..." to "..."`)
  const hasArrowChange =
    details.includes('->') ||
    details.includes('→') ||
    /changed from\s+/i.test(details) ||
    /\bfrom\s+["'].+?["']\s+to\s+["'].+?["']/i.test(details);

  if (!hasArrowChange) {
    return (
      <span className={`leading-relaxed break-words ${className}`}>
        {renderHighlightedPlainText(details)}
      </span>
    );
  }

  let prefixDescription = '';
  let diffsText = details;

  const arrowPos = (() => {
    const candidates = [
      details.indexOf('->'),
      details.indexOf('→'),
      details.toLowerCase().indexOf('changed from'),
      details.search(/\bfrom\s+["']/i),
    ].filter((idx) => idx >= 0);
    return candidates.length > 0 ? Math.min(...candidates) : -1;
  })();

  const firstColonIdx = details.indexOf(':');
  if (firstColonIdx > -1 && arrowPos > -1 && firstColonIdx < arrowPos) {
    const secondColonIdx = details.indexOf(':', firstColonIdx + 1);
    const hasBracketGroupAfterFirstColon =
      details.indexOf('[', firstColonIdx + 1) > -1 &&
      details.indexOf('[', firstColonIdx + 1) < arrowPos;

    if (
      (secondColonIdx > -1 && secondColonIdx < arrowPos) ||
      hasBracketGroupAfterFirstColon
    ) {
      prefixDescription = details.substring(0, firstColonIdx).trim();
      diffsText = details.substring(firstColonIdx + 1).trim();
    }
  }

  const segments = splitDiffSegments(diffsText);

  return (
    <div className={`space-y-2 mt-1 text-left ${className}`}>
      {prefixDescription && (
        <div className="font-semibold text-slate-800 dark:text-slate-200 text-xs">
          {renderHighlightedPlainText(prefixDescription)}:
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {segments.map((segment, idx) => {
          // Handle grouped bracket diffs: `"PRODUCT NAME" [Price: ₱50 -> ₱60, Stock: 10 -> 15]`
          const bracketMatch = segment.match(/^(.+?)\s*\[(.+)\]\s*\.?$/);
          if (bracketMatch) {
            const itemTitle = bracketMatch[1].trim();
            const innerSegments = splitDiffSegments(bracketMatch[2]);
            const innerDiffs = innerSegments.map((s) => ({
              raw: s,
              diff: parseSingleDiffSegment(s),
            }));
            if (innerDiffs.some((x) => x.diff !== null)) {
              return (
                <div
                  key={idx}
                  className="w-full p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 space-y-1.5"
                >
                  <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    {renderHighlightedPlainText(itemTitle)}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {innerDiffs.map((entry, subIdx) =>
                      entry.diff ? (
                        <DiffPill key={subIdx} diff={entry.diff} />
                      ) : (
                        <div
                          key={subIdx}
                          className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100/70 dark:bg-slate-800/70 px-2 py-1 rounded border border-slate-200/60 dark:border-slate-700/60"
                        >
                          {entry.raw}
                        </div>
                      )
                    )}
                  </div>
                </div>
              );
            }
          }

          const diff = parseSingleDiffSegment(segment);
          if (diff) {
            return <DiffPill key={idx} diff={diff} />;
          }

          return (
            <div
              key={idx}
              className="text-xs text-slate-600 dark:text-slate-300 bg-slate-100/60 dark:bg-slate-900/60 px-2 py-1 rounded border border-slate-200/60 dark:border-slate-800/60"
            >
              {renderHighlightedPlainText(segment)}
            </div>
          );
        })}
      </div>
    </div>
  );
};
