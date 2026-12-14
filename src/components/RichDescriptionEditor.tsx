import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bold,
  ClipboardPaste,
  Heading2,
  Italic,
  List,
  ListOrdered,
  RemoveFormatting,
  Underline,
} from 'lucide-react';
import {
  isRichHtmlEmpty,
  MAX_RICH_DESCRIPTION_LENGTH,
  MAX_VISIBLE_DESCRIPTION_CHARS,
  parseRichHtmlToSafeDomNodes,
  plainTextFromRichHtml,
  sanitizeClipboardPasteHtml,
  sanitizeRichDescriptionHtml,
} from '../utils/richDescription';

interface RichDescriptionEditorProps {
  value: string;
  onChange: (nextHtml: string) => void;
  onSubmitShortcut?: () => void;
  placeholder?: string;
  autoFocusTrigger?: number | boolean;
  minHeightClass?: string;
  maxVisibleChars?: number;
  maxLength?: number;
  ariaLabel?: string;
}

interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  heading: boolean;
  ul: boolean;
  ol: boolean;
}

const BLOCK_NODE_NAMES = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'BLOCKQUOTE', 'HR', 'DIV']);

function serializeEditorElement(el: HTMLElement): string {
  const serializer = new XMLSerializer();
  let raw = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === 3) {
      raw += (child.textContent || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    } else if (child.nodeType === 1) {
      raw += serializer.serializeToString(child);
    }
  }
  return raw;
}

function findDirectChildBlock(root: HTMLElement, node: Node | null): Element | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.parentNode === root && cur.nodeType === 1) {
      const el = cur as Element;
      if (BLOCK_NODE_NAMES.has(el.tagName)) return el;
    }
    cur = cur.parentNode;
  }
  return null;
}

export const RichDescriptionEditor: React.FC<RichDescriptionEditorProps> = ({
  value,
  onChange,
  onSubmitShortcut,
  placeholder = 'Paste formatted text (Ctrl+V) or write here with bold headings, lists, and paragraphs...',
  autoFocusTrigger,
  minHeightClass = 'min-h-[120px]',
  maxVisibleChars = MAX_VISIBLE_DESCRIPTION_CHARS,
  maxLength = MAX_RICH_DESCRIPTION_LENGTH,
  ariaLabel = 'Video description rich text editor',
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>('');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [formats, setFormats] = useState<ActiveFormats>({
    bold: false,
    italic: false,
    underline: false,
    heading: false,
    ul: false,
    ol: false,
  });

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const normalizedIncoming = sanitizeRichDescriptionHtml(value, {
      maxVisibleChars,
      maxHtmlLength: maxLength,
    });
    if (normalizedIncoming === lastEmittedRef.current) {
      return;
    }
    lastEmittedRef.current = normalizedIncoming;
    const nodes = parseRichHtmlToSafeDomNodes(normalizedIncoming, document, {
      maxVisibleChars,
      maxHtmlLength: maxLength,
    });
    el.replaceChildren(...nodes);
  }, [maxLength, maxVisibleChars, value]);

  useEffect(() => {
    if (!autoFocusTrigger) return;
    const timer = window.setTimeout(() => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      if (sel && el.childNodes.length > 0) {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }, 25);
    return () => window.clearTimeout(timer);
  }, [autoFocusTrigger]);

  const syncActiveFormats = useCallback(() => {
    const el = editorRef.current;
    if (!el || typeof document === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;

    let headingActive = false;
    let cur: Node | null = sel.anchorNode;
    while (cur && cur !== el) {
      if (cur.nodeType === 1) {
        const tag = (cur as Element).tagName.toLowerCase();
        if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
          headingActive = true;
          break;
        }
      }
      cur = cur.parentNode;
    }

    try {
      setFormats({
        bold: headingActive || document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        heading: headingActive,
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      // Ignore queryCommandState restrictions in headless browsers
    }
  }, []);

  useEffect(() => {
    const onSelectionChange = () => syncActiveFormats();
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [syncActiveFormats]);

  const emitCurrentHtml = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const rawHtml = serializeEditorElement(el);
    const sanitized = sanitizeRichDescriptionHtml(rawHtml, {
      maxVisibleChars,
      maxHtmlLength: maxLength,
    });
    lastEmittedRef.current = sanitized;
    onChange(sanitized);
    syncActiveFormats();
  }, [maxLength, maxVisibleChars, onChange, syncActiveFormats]);

  const insertSanitizedFragmentAtCursor = useCallback(
    (htmlPayload: string, plainPayload: string, replaceIfEmptyOnly = false) => {
      const el = editorRef.current;
      if (!el) return;

      const sanitized = sanitizeClipboardPasteHtml(htmlPayload, plainPayload, {
        maxVisibleChars,
        maxHtmlLength: maxLength,
      });
      if (!sanitized) return;

      el.focus();
      const nodes = parseRichHtmlToSafeDomNodes(sanitized, document);
      if (nodes.length === 0) return;

      const editorCurrentlyEmpty = isRichHtmlEmpty(serializeEditorElement(el));
      const sel = window.getSelection();

      if (editorCurrentlyEmpty && (replaceIfEmptyOnly || !sel || sel.rangeCount === 0 || el.contains(sel.anchorNode))) {
        el.replaceChildren(...nodes);
        if (sel) {
          const last = el.lastChild;
          if (last) {
            const after = document.createRange();
            after.setStartAfter(last);
            after.collapse(true);
            sel.removeAllRanges();
            sel.addRange(after);
          }
        }
        emitCurrentHtml();
        return;
      }

      if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
        for (const node of nodes) {
          el.appendChild(node);
        }
        emitCurrentHtml();
        return;
      }

      const range = sel.getRangeAt(0);
      range.deleteContents();

      const hasBlockInsert = nodes.some(
        (n) => n.nodeType === 1 && BLOCK_NODE_NAMES.has((n as Element).tagName)
      );
      const enclosingBlock = hasBlockInsert ? findDirectChildBlock(el, range.startContainer) : null;

      let lastInserted: Node | null = null;
      if (enclosingBlock && enclosingBlock.parentNode === el) {
        // Split trailing content out of enclosingBlock so block nodes are never nested inside <p>
        const afterRange = document.createRange();
        afterRange.setStart(range.endContainer, range.endOffset);
        afterRange.setEndAfter(enclosingBlock.lastChild || enclosingBlock);
        const trailingFrag = afterRange.extractContents();

        const frag = document.createDocumentFragment();
        for (const node of nodes) {
          lastInserted = node;
          frag.appendChild(node);
        }

        const nextSibling = enclosingBlock.nextSibling;
        el.insertBefore(frag, nextSibling);

        if ((trailingFrag.textContent || '').trim().length > 0) {
          const trailingBlock = document.createElement('p');
          trailingBlock.appendChild(trailingFrag);
          el.insertBefore(trailingBlock, lastInserted ? lastInserted.nextSibling : nextSibling);
        }

        if (!(enclosingBlock.textContent || '').trim() && enclosingBlock.querySelectorAll('br').length === 0) {
          el.removeChild(enclosingBlock);
        }
      } else {
        const frag = document.createDocumentFragment();
        for (const node of nodes) {
          lastInserted = node;
          frag.appendChild(node);
        }
        range.insertNode(frag);
      }

      if (lastInserted) {
        const after = document.createRange();
        after.setStartAfter(lastInserted);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }

      emitCurrentHtml();
    },
    [emitCurrentHtml, maxLength, maxVisibleChars]
  );

  const handlePasteEvent = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    setPasteNotice(null);
    const html = e.clipboardData?.getData('text/html') || '';
    const plain = e.clipboardData?.getData('text/plain') || '';
    if (!html.trim() && !plain.trim()) return;
    insertSanitizedFragmentAtCursor(html, plain, false);
  };

  const handlePasteButtonClick = async () => {
    setPasteNotice(null);
    try {
      if (typeof navigator.clipboard?.read === 'function') {
        const items = await navigator.clipboard.read();
        let htmlText = '';
        let plainText = '';
        for (const item of items) {
          if (!htmlText && item.types.includes('text/html')) {
            const blob = await item.getType('text/html');
            htmlText = await blob.text();
          }
          if (!plainText && item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            plainText = await blob.text();
          }
        }
        if (htmlText.trim() || plainText.trim()) {
          insertSanitizedFragmentAtCursor(htmlText, plainText, true);
          return;
        }
      }
      const clipText = await navigator.clipboard.readText();
      if (clipText && clipText.trim()) {
        insertSanitizedFragmentAtCursor('', clipText, true);
        setPasteNotice('Plain text pasted. For bold headings from Word/Docs, press Ctrl+V directly inside the box.');
        return;
      }
      setPasteNotice('Clipboard is empty. Focus the box and press Ctrl+V.');
      editorRef.current?.focus();
    } catch {
      try {
        const clipText = await navigator.clipboard.readText();
        if (clipText && clipText.trim()) {
          insertSanitizedFragmentAtCursor('', clipText, true);
          setPasteNotice('Plain text pasted. Press Ctrl+V inside the box to preserve bold headings.');
          return;
        }
      } catch {
        // Ignore fallback error
      }
      setPasteNotice('Click inside the box below and press Ctrl+V (preserves exact formatting & bold headings).');
      editorRef.current?.focus();
    }
  };

  const runCommand = (cmd: string, arg?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      if (cmd === 'toggleHeading') {
        if (formats.heading) {
          document.execCommand('formatBlock', false, 'p');
        } else {
          document.execCommand('formatBlock', false, 'h3');
        }
      } else {
        document.execCommand(cmd, false, arg);
      }
    } catch {
      // Ignore unsupported execCommand edges
    }
    emitCurrentHtml();
  };

  const isEmpty = isRichHtmlEmpty(value);
  const plainLength = plainTextFromRichHtml(value).length;

  const toolBtnClass = (active: boolean) =>
    `min-h-[30px] px-2 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-medium transition-colors ${
      active
        ? 'bg-[#C8641B] dark:bg-[#E07E33] text-white'
        : 'text-zinc-700 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10'
    }`;

  return (
    <div className="space-y-1.5">
      <div className="rounded-xl overflow-hidden border border-black/15 dark:border-white/15 bg-white/95 dark:bg-zinc-900/90 focus-within:border-[#E07E33]">
        {/* Formatting Toolbar */}
        <div
          className="flex flex-wrap items-center justify-between gap-1 px-2 py-1.5 border-b border-black/10 dark:border-white/10 bg-zinc-50/90 dark:bg-zinc-950/60"
          role="toolbar"
          aria-label="Description formatting toolbar"
        >
          <div className="flex flex-wrap items-center gap-0.5">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('toggleHeading');
              }}
              className={toolBtnClass(formats.heading)}
              title="Bold Heading (H3)"
              aria-label="Toggle heading"
              aria-pressed={formats.heading}
            >
              <Heading2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Heading</span>
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('bold');
              }}
              className={toolBtnClass(formats.bold)}
              title="Bold (Ctrl+B)"
              aria-label="Bold"
              aria-pressed={formats.bold}
            >
              <Bold className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('italic');
              }}
              className={toolBtnClass(formats.italic)}
              title="Italic (Ctrl+I)"
              aria-label="Italic"
              aria-pressed={formats.italic}
            >
              <Italic className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('underline');
              }}
              className={toolBtnClass(formats.underline)}
              title="Underline (Ctrl+U)"
              aria-label="Underline"
              aria-pressed={formats.underline}
            >
              <Underline className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <span className="mx-1 h-4 w-px bg-black/10 dark:bg-white/10" aria-hidden="true" />

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('insertUnorderedList');
              }}
              className={toolBtnClass(formats.ul)}
              title="Bullet List"
              aria-label="Bullet list"
              aria-pressed={formats.ul}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('insertOrderedList');
              }}
              className={toolBtnClass(formats.ol)}
              title="Numbered List"
              aria-label="Numbered list"
              aria-pressed={formats.ol}
            >
              <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runCommand('removeFormat');
              }}
              className={toolBtnClass(false)}
              title="Clear formatting on selection"
              aria-label="Clear formatting"
            >
              <RemoveFormatting className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handlePasteButtonClick()}
            className="min-h-[30px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold bg-black/8 dark:bg-white/10 text-zinc-800 dark:text-zinc-100 hover:bg-black/15 dark:hover:bg-white/20 transition-colors"
            title="Paste preserving bold headings & formatting"
          >
            <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Paste</span>
          </button>
        </div>

        {/* WYSIWYG Editable Canvas */}
        <div className="relative">
          {isEmpty && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3 top-2.5 text-xs sm:text-sm text-zinc-400 select-none"
            >
              {placeholder}
            </div>
          )}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={ariaLabel}
            onInput={emitCurrentHtml}
            onBlur={emitCurrentHtml}
            onPaste={handlePasteEvent}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onSubmitShortcut) {
                e.preventDefault();
                emitCurrentHtml();
                onSubmitShortcut();
              }
            }}
            className={`${minHeightClass} max-h-[380px] overflow-y-auto px-3 py-2.5 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none leading-relaxed break-words [&_h2]:text-[15px] [&_h2]:sm:text-base [&_h2]:font-bold [&_h2]:text-zinc-950 [&_h2]:dark:text-white [&_h2]:mt-3 [&_h2]:mb-1 [&_h2]:first:mt-0 [&_h2]:leading-snug [&_h3]:text-sm [&_h3]:sm:text-[15px] [&_h3]:font-bold [&_h3]:text-zinc-950 [&_h3]:dark:text-white [&_h3]:mt-2.5 [&_h3]:mb-1 [&_h3]:first:mt-0 [&_h3]:leading-snug [&_strong]:font-bold [&_strong]:text-zinc-950 [&_strong]:dark:text-white [&_b]:font-bold [&_b]:text-zinc-950 [&_b]:dark:text-white [&_em]:italic [&_i]:italic [&_u]:underline [&_u]:underline-offset-2 [&_s]:line-through [&_p]:mb-2 [&_p]:last:mb-0 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_ol]:space-y-1 [&_hr]:my-2.5 [&_hr]:border-black/10 [&_hr]:dark:border-white/10 [&_blockquote]:border-l-2 [&_blockquote]:border-[#C8641B] [&_blockquote]:pl-3 [&_blockquote]:italic [&_a]:underline [&_a]:text-[#B85814] [&_a]:dark:text-[#EE8B42]`}
          />
        </div>
      </div>

      {pasteNotice && (
        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">{pasteNotice}</p>
      )}
      <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
        <span>Ctrl+V preserves exact bold headings, lists &amp; spacing</span>
        <span
          className={`font-mono tabular-nums ${
            plainLength >= maxVisibleChars ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''
          }`}
        >
          {plainLength.toLocaleString('en-US')} / {maxVisibleChars.toLocaleString('en-US')} chars
        </span>
      </div>
    </div>
  );
};
