import { isSafeHttpUrl } from './videoPlatform';

export const MAX_VISIBLE_DESCRIPTION_CHARS = 10000;
export const MAX_RICH_DESCRIPTION_LENGTH = 60000;

export interface SanitizeRichOptions {
  maxVisibleChars?: number;
  maxHtmlLength?: number;
  preserveTextNewlines?: boolean;
}

const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'meta',
  'link',
  'title',
  'head',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'img',
  'picture',
  'video',
  'audio',
  'source',
  'canvas',
]);

const BLOCK_ELEMENT_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'hr',
  'section',
  'article',
  'header',
  'footer',
  'aside',
  'table',
  'thead',
  'tbody',
  'tr',
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getInlineStyleValue(el: Element, prop: string): string {
  const htmlEl = el as HTMLElement;
  if (htmlEl.style && typeof htmlEl.style.getPropertyValue === 'function') {
    const val = htmlEl.style.getPropertyValue(prop);
    if (val) return val.trim().toLowerCase();
  }
  const attr = el.getAttribute('style') || '';
  const regex = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const match = attr.match(regex);
  return match ? match[1].trim().toLowerCase() : '';
}

function isFontWeightBold(weight: string): boolean {
  if (!weight) return false;
  if (weight === 'bold' || weight === 'bolder') return true;
  const num = Number.parseInt(weight, 10);
  return Number.isFinite(num) && num >= 600;
}

function isFontWeightExplicitNormal(weight: string): boolean {
  if (!weight) return false;
  if (weight === 'normal' || weight === 'lighter') return true;
  const num = Number.parseInt(weight, 10);
  return Number.isFinite(num) && num > 0 && num < 600;
}

function isLargeHeadingFontSize(size: string): boolean {
  if (!size) return false;
  const pxMatch = size.match(/^([\d.]+)\s*px$/i);
  if (pxMatch) return Number.parseFloat(pxMatch[1]) >= 17.5;
  const ptMatch = size.match(/^([\d.]+)\s*pt$/i);
  if (ptMatch) return Number.parseFloat(ptMatch[1]) >= 13.5;
  const remMatch = size.match(/^([\d.]+)\s*(?:rem|em)$/i);
  if (remMatch) return Number.parseFloat(remMatch[1]) >= 1.15;
  return false;
}

function hasBoldClass(el: Element): boolean {
  const cls = el.getAttribute('class') || '';
  return /\bfont-(?:bold|semibold|extrabold|black)\b/i.test(cls);
}

function hasPreWhitespace(el: Element): boolean {
  const ws = getInlineStyleValue(el, 'white-space');
  if (ws === 'pre' || ws === 'pre-wrap' || ws === 'pre-line' || ws === 'break-spaces') {
    return true;
  }
  const cls = el.getAttribute('class') || '';
  return /\bwhitespace-(?:pre|pre-wrap|pre-line|break-spaces)\b/i.test(cls);
}

function isWordHeadingClass(el: Element): 'h2' | 'h3' | null {
  const cls = el.getAttribute('class') || '';
  if (/\b(?:MsoTitle|MsoHeading1|MsoHeading2)\b/i.test(cls)) return 'h2';
  if (/\bMsoHeading[3-6]\b/i.test(cls)) return 'h3';
  if (el.getAttribute('role') === 'heading') {
    const level = el.getAttribute('aria-level');
    return level === '1' || level === '2' ? 'h2' : 'h3';
  }
  return null;
}

function hasBlockChild(el: Element): boolean {
  for (let i = 0; i < el.children.length; i++) {
    if (BLOCK_ELEMENT_TAGS.has(el.children[i].tagName.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function wrapWithInlineFormatting(
  innerHtml: string,
  opts: { bold: boolean; italic: boolean; underline: boolean; strike: boolean }
): string {
  let out = innerHtml;
  if (!out) return '';
  if (opts.strike && !/^<s>[\s\S]*<\/s>$/i.test(out)) {
    out = `<s>${out}</s>`;
  }
  if (opts.underline && !/^<u>[\s\S]*<\/u>$/i.test(out)) {
    out = `<u>${out}</u>`;
  }
  if (opts.italic && !/^<em>[\s\S]*<\/em>$/i.test(out)) {
    out = `<em>${out}</em>`;
  }
  if (opts.bold && !/^<strong>[\s\S]*<\/strong>$/i.test(out)) {
    out = `<strong>${out}</strong>`;
  }
  return out;
}

function containsLargeBoldSpanOnly(el: Element): boolean {
  if (el.children.length !== 1) return false;
  const child = el.children[0];
  const weight = getInlineStyleValue(child, 'font-weight');
  const size = getInlineStyleValue(child, 'font-size');
  const childText = (child.textContent || '').trim();
  const totalText = (el.textContent || '').trim();
  return (
    Boolean(totalText) &&
    childText === totalText &&
    (isFontWeightBold(weight) || hasBoldClass(child) || child.tagName.toLowerCase() === 'strong' || child.tagName.toLowerCase() === 'b') &&
    isLargeHeadingFontSize(size)
  );
}

function serializeSanitizedNode(
  node: Node,
  preserveNewlines: boolean,
  insideListItem = false
): string {
  if (node.nodeType === 3) {
    const rawText = (node.textContent || '').replace(/\u00a0/g, ' ');
    if (!rawText) return '';
    if (preserveNewlines) {
      // Ignore pure indentation whitespace between block siblings unless it contains multiple blank lines inside inline context
      if (/^[ \t]*\r?\n[ \t]*$/.test(rawText) && node.parentElement?.tagName.toLowerCase() === 'body') {
        return '';
      }
      const normalized = rawText.replace(/\r\n?/g, '\n');
      return normalized.split('\n').map(escapeHtml).join('<br>');
    }
    // Collapse pure inter-element whitespace newlines when not in pre mode
    if (/^\s+$/.test(rawText) && rawText.includes('\n')) {
      return ' ';
    }
    return escapeHtml(rawText);
  }
  if (node.nodeType !== 1) return '';

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (BLOCKED_TAGS.has(tag)) return '';

  if (tag === 'br') return '<br>';
  if (tag === 'hr') return '<hr>';

  const nextPreserveNewlines = preserveNewlines || tag === 'pre' || hasPreWhitespace(el);
  const nextInsideLi = insideListItem || tag === 'li';

  let childrenHtml = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    // Skip pure indentation whitespace between block siblings
    if (
      child.nodeType === 3 &&
      !nextPreserveNewlines &&
      /^\s+$/.test(child.textContent || '') &&
      (child.textContent || '').includes('\n') &&
      hasBlockChild(el)
    ) {
      continue;
    }
    const piece = serializeSanitizedNode(child, nextPreserveNewlines, nextInsideLi);
    if (tag === 'li' && i > 0 && child.nodeType === 1 && (child as Element).tagName.toLowerCase() === 'p') {
      if (childrenHtml && piece) childrenHtml += '<br>';
    }
    childrenHtml += piece;
  }

  const weight = getInlineStyleValue(el, 'font-weight');
  const styleFont = getInlineStyleValue(el, 'font-style');
  const textDec =
    getInlineStyleValue(el, 'text-decoration-line') ||
    getInlineStyleValue(el, 'text-decoration');
  const fontSize = getInlineStyleValue(el, 'font-size');

  const styleBold = isFontWeightBold(weight) || hasBoldClass(el);
  const styleItalic = styleFont === 'italic' || styleFont === 'oblique';
  const styleUnderline = textDec.includes('underline');
  const styleStrike = textDec.includes('line-through');

  const wordHeading = isWordHeadingClass(el);
  if (tag === 'h1' || tag === 'h2' || wordHeading === 'h2') {
    const clean = childrenHtml.trim();
    if (!clean) return '';
    return `<h2>${wrapWithInlineFormatting(clean, {
      bold: false,
      italic: styleItalic,
      underline: styleUnderline,
      strike: styleStrike,
    })}</h2>`;
  }

  if (tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6' || wordHeading === 'h3') {
    const clean = childrenHtml.trim();
    if (!clean) return '';
    return `<h3>${wrapWithInlineFormatting(clean, {
      bold: false,
      italic: styleItalic,
      underline: styleUnderline,
      strike: styleStrike,
    })}</h3>`;
  }

  if (tag === 'font') {
    const sizeAttr = Number.parseInt(el.getAttribute('size') || '', 10);
    const formatted = wrapWithInlineFormatting(childrenHtml, {
      bold: styleBold,
      italic: styleItalic,
      underline: styleUnderline,
      strike: styleStrike,
    });
    if (Number.isFinite(sizeAttr) && sizeAttr >= 5 && !hasBlockChild(el)) {
      return `<h3><strong>${formatted}</strong></h3>`;
    }
    return formatted;
  }

  if (tag === 'p' || tag === 'pre') {
    if (hasBlockChild(el)) {
      return childrenHtml;
    }
    const trimmed = childrenHtml.trim();
    if (insideListItem) {
      return trimmed === '<br>' ? '' : trimmed;
    }
    if (!trimmed || trimmed === '<br>') return '<p><br></p>';
    const formatted = wrapWithInlineFormatting(trimmed, {
      bold: styleBold,
      italic: styleItalic,
      underline: styleUnderline,
      strike: styleStrike,
    });
    if ((styleBold && isLargeHeadingFontSize(fontSize)) || containsLargeBoldSpanOnly(el)) {
      return `<h3>${formatted}</h3>`;
    }
    return `<p>${formatted}</p>`;
  }

  if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'header' || tag === 'tr') {
    if (hasBlockChild(el)) {
      return childrenHtml;
    }
    const trimmed = childrenHtml.trim();
    if (insideListItem) {
      return trimmed === '<br>' ? '' : trimmed;
    }
    if (!trimmed) return '';
    if (trimmed === '<br>') return '<p><br></p>';
    const formatted = wrapWithInlineFormatting(trimmed, {
      bold: styleBold,
      italic: styleItalic,
      underline: styleUnderline,
      strike: styleStrike,
    });
    if ((styleBold && isLargeHeadingFontSize(fontSize)) || containsLargeBoldSpanOnly(el)) {
      return `<h3>${formatted}</h3>`;
    }
    return `<p>${formatted}</p>`;
  }

  if (tag === 'blockquote') {
    const clean = childrenHtml.trim();
    return clean ? `<blockquote>${clean}</blockquote>` : '';
  }

  if (tag === 'ul' || tag === 'ol') {
    const clean = childrenHtml.trim();
    return clean ? `<${tag}>${clean}</${tag}>` : '';
  }

  if (tag === 'li') {
    const clean = childrenHtml.trim();
    return clean ? `<li>${clean}</li>` : '';
  }

  if (tag === 'strong' || tag === 'b') {
    // Google Docs wraps copied fragments in <b style="font-weight:normal">
    const isBold = !isFontWeightExplicitNormal(weight);
    return wrapWithInlineFormatting(childrenHtml, {
      bold: isBold,
      italic: styleItalic,
      underline: styleUnderline,
      strike: styleStrike,
    });
  }

  if (tag === 'em' || tag === 'i') {
    const isItalic = styleFont !== 'normal';
    return wrapWithInlineFormatting(childrenHtml, {
      bold: styleBold,
      italic: isItalic,
      underline: styleUnderline,
      strike: styleStrike,
    });
  }

  if (tag === 'u') {
    return wrapWithInlineFormatting(childrenHtml, {
      bold: styleBold,
      italic: styleItalic,
      underline: true,
      strike: styleStrike,
    });
  }

  if (tag === 's' || tag === 'del' || tag === 'strike') {
    return wrapWithInlineFormatting(childrenHtml, {
      bold: styleBold,
      italic: styleItalic,
      underline: styleUnderline,
      strike: true,
    });
  }

  if (tag === 'a') {
    const href = (el.getAttribute('href') || '').trim();
    const formatted = wrapWithInlineFormatting(childrenHtml, {
      bold: styleBold,
      italic: styleItalic,
      underline: false,
      strike: styleStrike,
    });
    if (href && isSafeHttpUrl(href)) {
      return `<a href="${escapeAttr(href)}">${formatted}</a>`;
    }
    return formatted;
  }

  if (tag === 'td' || tag === 'th') {
    const clean = childrenHtml.trim();
    if (!clean) return '';
    const prefix = el.previousElementSibling ? ' · ' : '';
    return tag === 'th' ? `${prefix}<strong>${clean}</strong>` : `${prefix}${clean}`;
  }

  return wrapWithInlineFormatting(childrenHtml, {
    bold: styleBold,
    italic: styleItalic,
    underline: styleUnderline,
    strike: styleStrike,
  });
}

function plainTextToRichHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';
  const paragraphs = normalized.split(/\n{2,}/);
  return paragraphs
    .map((para) => {
      const lines = para.split('\n').map((line) => escapeHtml(line));
      return `<p>${lines.join('<br>')}</p>`;
    })
    .join('');
}

function collapseRedundantTags(html: string): string {
  let out = html;
  for (let i = 0; i < 3; i++) {
    out = out
      .replace(/<strong>\s*<strong>([\s\S]*?)<\/strong>\s*<\/strong>/gi, '<strong>$1</strong>')
      .replace(/<em>\s*<em>([\s\S]*?)<\/em>\s*<\/em>/gi, '<em>$1</em>')
      .replace(/<u>\s*<u>([\s\S]*?)<\/u>\s*<\/u>/gi, '<u>$1</u>')
      .replace(/<strong>\s*<\/strong>/gi, '')
      .replace(/<em>\s*<\/em>/gi, '')
      .replace(/<u>\s*<\/u>/gi, '')
      .replace(/<s>\s*<\/s>/gi, '');
  }
  out = out.replace(/^(?:<p><br><\/p>)+/i, '').replace(/(?:<p><br><\/p>)+$/i, '');
  return out.trim();
}

function enforceVisibleCharLimit(html: string, maxVisibleChars: number): string {
  if (!html || typeof DOMParser === 'undefined') return html;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  let remaining = maxVisibleChars;
  let truncated = false;

  const trimNode = (node: Node) => {
    if (truncated) {
      node.parentNode?.removeChild(node);
      return;
    }
    if (node.nodeType === 3) {
      const text = node.textContent || '';
      if (text.length <= remaining) {
        remaining -= text.length;
      } else {
        node.textContent = text.slice(0, Math.max(0, remaining));
        remaining = 0;
        truncated = true;
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const children = Array.from(node.childNodes);
    for (const child of children) {
      trimNode(child);
    }
  };

  const bodyChildren = Array.from(parsed.body.childNodes);
  for (const child of bodyChildren) {
    trimNode(child);
  }

  return parsed.body.innerHTML.trim();
}

function enforceMaxHtmlLength(html: string, maxHtmlLength: number): string {
  if (html.length <= maxHtmlLength) return html;
  if (typeof DOMParser !== 'undefined') {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const body = parsed.body;
    while (body.lastChild && body.innerHTML.length > maxHtmlLength) {
      body.removeChild(body.lastChild);
    }
    const trimmed = body.innerHTML.trim();
    if (trimmed && trimmed.length <= maxHtmlLength) return trimmed;
  }
  const plain = plainTextFromRichHtml(html).slice(0, Math.max(0, maxHtmlLength - 16));
  return plain ? `<p>${escapeHtml(plain)}</p>`.slice(0, maxHtmlLength) : '';
}

export function sanitizeRichDescriptionHtml(
  raw: string,
  optionsOrMaxLength: number | SanitizeRichOptions = MAX_RICH_DESCRIPTION_LENGTH
): string {
  const opts: SanitizeRichOptions =
    typeof optionsOrMaxLength === 'number'
      ? {
          maxVisibleChars: MAX_VISIBLE_DESCRIPTION_CHARS,
          maxHtmlLength: optionsOrMaxLength,
          preserveTextNewlines: false,
        }
      : {
          maxVisibleChars: optionsOrMaxLength.maxVisibleChars ?? MAX_VISIBLE_DESCRIPTION_CHARS,
          maxHtmlLength: optionsOrMaxLength.maxHtmlLength ?? MAX_RICH_DESCRIPTION_LENGTH,
          preserveTextNewlines: Boolean(optionsOrMaxLength.preserveTextNewlines),
        };

  const input = (raw || '').trim();
  if (!input) return '';

  const looksLikeHtml =
    /<(?:p|div|br|hr|h[1-6]|strong|b|em|i|u|s|del|strike|ul|ol|li|blockquote|pre|span|font|a|table|tr|td|th)\b[^>]*>/i.test(
      input
    );

  if (!looksLikeHtml) {
    const converted = plainTextToRichHtml(input);
    const boundedVisible = enforceVisibleCharLimit(converted, opts.maxVisibleChars!);
    return enforceMaxHtmlLength(boundedVisible, opts.maxHtmlLength!);
  }

  if (typeof DOMParser === 'undefined') {
    const stripped = input
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '')
      .trim();
    return stripped.slice(0, opts.maxHtmlLength!);
  }

  const doc = new DOMParser().parseFromString(input, 'text/html');
  let serialized = '';
  for (let i = 0; i < doc.body.childNodes.length; i++) {
    serialized += serializeSanitizedNode(doc.body.childNodes[i], Boolean(opts.preserveTextNewlines));
  }
  const cleaned = collapseRedundantTags(serialized);
  if (!cleaned) return '';
  const boundedVisible = enforceVisibleCharLimit(cleaned, opts.maxVisibleChars!);
  return enforceMaxHtmlLength(boundedVisible, opts.maxHtmlLength!);
}

/**
 * Preserves exact formatting AND line breaks when pasting from Chrome/Word/Docs/YouTube/ChatGPT.
 * If the clipboard's `text/html` dropped CSS `white-space: pre-wrap` classes, compares against
 * `text/plain` line breaks and automatically preserves newlines inside inline HTML text nodes.
 */
export function sanitizeClipboardPasteHtml(
  htmlPayload: string,
  plainPayload: string,
  options?: SanitizeRichOptions
): string {
  const html = (htmlPayload || '').trim();
  const plain = (plainPayload || '').replace(/\r\n?/g, '\n').trim();

  if (!html) {
    return sanitizeRichDescriptionHtml(plain, options);
  }

  const firstPass = sanitizeRichDescriptionHtml(html, options);
  if (!plain || !plain.includes('\n')) {
    return firstPass;
  }

  // Count structural line breaks in `firstPass` vs `plain`
  const plainLines = plain.split('\n').filter((line) => line.trim().length > 0).length;
  const htmlBreaks = (firstPass.match(/<(?:br|hr)\b|<\/(?:p|h[1-6]|li|blockquote)>/gi) || []).length;

  // If clipboard plain text has noticeably more visual lines than structural HTML breaks, preserve text-node newlines
  if (plainLines >= 2 && plainLines > htmlBreaks + 1) {
    const preserved = sanitizeRichDescriptionHtml(html, {
      ...options,
      preserveTextNewlines: true,
    });
    const preservedBreaks = (preserved.match(/<(?:br|hr)\b|<\/(?:p|h[1-6]|li|blockquote)>/gi) || []).length;
    if (preservedBreaks >= htmlBreaks) {
      return preserved;
    }
  }

  return firstPass;
}

export function plainTextFromRichHtml(raw: string): string {
  const input = (raw || '').trim();
  if (!input) return '';
  if (typeof DOMParser === 'undefined') {
    return input
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|h[1-6]|li|div|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const doc = new DOMParser().parseFromString(input, 'text/html');
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push((node.textContent || '').replace(/\u00a0/g, ' '));
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = (node as Element).tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) return;
    if (tag === 'br' || tag === 'hr') {
      parts.push('\n');
      return;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      walk(node.childNodes[i]);
    }
    if (BLOCK_ELEMENT_TAGS.has(tag)) {
      parts.push('\n');
    }
  };
  walk(doc.body);
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function isRichHtmlEmpty(raw: string): boolean {
  return plainTextFromRichHtml(raw).length === 0;
}

const ALLOWED_DOM_TAGS = new Set([
  'h2',
  'h3',
  'h4',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'blockquote',
  'a',
]);

/**
 * Converts sanitized HTML into fresh, safe DOM nodes owned by `targetDoc`
 * so the contentEditable editor never assigns `innerHTML`.
 */
export function parseRichHtmlToSafeDomNodes(
  rawHtml: string,
  targetDoc: Document,
  options: number | SanitizeRichOptions = MAX_RICH_DESCRIPTION_LENGTH
): Node[] {
  const sanitized = sanitizeRichDescriptionHtml(rawHtml, options);
  if (!sanitized || typeof DOMParser === 'undefined') return [];

  const parsed = new DOMParser().parseFromString(sanitized, 'text/html');
  const buildNode = (node: Node): Node | null => {
    if (node.nodeType === 3) {
      return targetDoc.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== 1) return null;

    const el = node as Element;
    const rawTag = el.tagName.toLowerCase();
    const tag = rawTag === 'b' ? 'strong' : rawTag === 'i' ? 'em' : rawTag;

    if (!ALLOWED_DOM_TAGS.has(tag)) {
      const frag = targetDoc.createDocumentFragment();
      for (let i = 0; i < el.childNodes.length; i++) {
        const child = buildNode(el.childNodes[i]);
        if (child) frag.appendChild(child);
      }
      return frag;
    }

    const cleanEl = targetDoc.createElement(tag);
    if (tag === 'a') {
      const href = (el.getAttribute('href') || '').trim();
      if (href && isSafeHttpUrl(href)) {
        cleanEl.setAttribute('href', href);
        cleanEl.setAttribute('target', '_blank');
        cleanEl.setAttribute('rel', 'noopener noreferrer');
      }
    }
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = buildNode(el.childNodes[i]);
      if (child) cleanEl.appendChild(child);
    }
    return cleanEl;
  };

  const result: Node[] = [];
  for (let i = 0; i < parsed.body.childNodes.length; i++) {
    const built = buildNode(parsed.body.childNodes[i]);
    if (built) result.push(built);
  }
  return result;
}
