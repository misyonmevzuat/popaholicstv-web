import React, { useMemo } from 'react';
import { sanitizeRichDescriptionHtml } from '../utils/richDescription';
import { isSafeHttpUrl } from '../utils/videoPlatform';

interface RichDescriptionViewProps {
  html: string;
  className?: string;
  variant?: 'compact' | 'article';
}

function renderDomNodeToReact(
  node: Node,
  key: string,
  variant: 'compact' | 'article' = 'compact'
): React.ReactNode {
  if (node.nodeType === 3) {
    return node.textContent || '';
  }
  if (node.nodeType !== 1) return null;

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const children: React.ReactNode[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = renderDomNodeToReact(el.childNodes[i], `${key}-${i}`, variant);
    if (child !== null && child !== '') {
      children.push(child);
    }
  }

  const isArticle = variant === 'article';

  switch (tag) {
    case 'br':
      return <br key={key} />;
    case 'hr':
      return <hr key={key} className="my-4 border-black/10 dark:border-white/10" />;
    case 'h1':
    case 'h2':
      return (
        <h2
          key={key}
          className={
            isArticle
              ? 'text-lg sm:text-xl font-extrabold tracking-tight text-zinc-950 dark:text-white mt-7 mb-2.5 first:mt-0 leading-snug'
              : 'text-[15px] sm:text-base font-bold tracking-tight text-zinc-950 dark:text-white mt-3 mb-1 first:mt-0 leading-snug'
          }
        >
          {children}
        </h2>
      );
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return (
        <h3
          key={key}
          className={
            isArticle
              ? 'text-base sm:text-[17px] font-bold tracking-tight text-zinc-900 dark:text-zinc-100 mt-5 mb-2 first:mt-0 leading-snug'
              : 'text-sm sm:text-[15px] font-bold tracking-tight text-zinc-950 dark:text-white mt-2.5 mb-1 first:mt-0 leading-snug'
          }
        >
          {children}
        </h3>
      );
    case 'p':
      return (
        <p
          key={key}
          className={
            isArticle
              ? 'mb-4 last:mb-0 text-[15px] sm:text-base leading-[1.75] text-zinc-700 dark:text-zinc-200 break-words'
              : 'mb-2 last:mb-0 leading-relaxed break-words'
          }
        >
          {children.length > 0 ? children : <br />}
        </p>
      );
    case 'strong':
    case 'b':
      return (
        <strong key={key} className="font-bold text-zinc-950 dark:text-white">
          {children}
        </strong>
      );
    case 'em':
    case 'i':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'u':
      return (
        <u key={key} className="underline underline-offset-2">
          {children}
        </u>
      );
    case 's':
    case 'del':
    case 'strike':
      return (
        <s key={key} className="line-through opacity-80">
          {children}
        </s>
      );
    case 'ul':
      return (
        <ul
          key={key}
          className={
            isArticle
              ? 'list-disc pl-6 mb-4 last:mb-0 space-y-2 text-[15px] sm:text-base text-zinc-700 dark:text-zinc-200'
              : 'list-disc pl-5 mb-2 last:mb-0 space-y-1'
          }
        >
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol
          key={key}
          className={
            isArticle
              ? 'list-decimal pl-6 mb-4 last:mb-0 space-y-2 text-[15px] sm:text-base text-zinc-700 dark:text-zinc-200'
              : 'list-decimal pl-5 mb-2 last:mb-0 space-y-1'
          }
        >
          {children}
        </ol>
      );
    case 'li':
      return (
        <li key={key} className={isArticle ? 'leading-[1.7] break-words' : 'leading-relaxed break-words'}>
          {children}
        </li>
      );
    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="border-l-2 border-[#C8641B] dark:border-[#EE8B42] pl-3.5 my-3 italic text-zinc-700 dark:text-zinc-300"
        >
          {children}
        </blockquote>
      );
    case 'a': {
      const href = (el.getAttribute('href') || '').trim();
      if (href && isSafeHttpUrl(href)) {
        return (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#B85814] dark:text-[#EE8B42] underline underline-offset-2 hover:opacity-85 break-all"
          >
            {children}
          </a>
        );
      }
      return <React.Fragment key={key}>{children}</React.Fragment>;
    }
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

export const RichDescriptionView: React.FC<RichDescriptionViewProps> = ({
  html,
  className = '',
  variant = 'compact',
}) => {
  const nodes = useMemo(() => {
    const clean =
      variant === 'article'
        ? sanitizeRichDescriptionHtml(html, { maxVisibleChars: 100000, maxHtmlLength: 120000 })
        : sanitizeRichDescriptionHtml(html);
    if (!clean) return [];
    if (typeof DOMParser === 'undefined') {
      return [clean];
    }
    const parsed = new DOMParser().parseFromString(clean, 'text/html');
    const out: React.ReactNode[] = [];
    for (let i = 0; i < parsed.body.childNodes.length; i++) {
      const rendered = renderDomNodeToReact(parsed.body.childNodes[i], `desc-${i}`, variant);
      if (rendered !== null && rendered !== '') {
        out.push(rendered);
      }
    }
    return out;
  }, [html, variant]);

  return (
    <div
      className={
        variant === 'article'
          ? `text-[15px] sm:text-base text-zinc-800 dark:text-zinc-200 ${className}`
          : `text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 ${className}`
      }
    >
      {nodes}
    </div>
  );
};
