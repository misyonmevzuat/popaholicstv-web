import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Globe,
  Heart,
  Loader2,
  Mail,
  Send,
  Shield,
  X,
} from 'lucide-react';
import type { SiteSettings } from '../types';

export type LegalModalKind = 'privacy' | 'terms' | 'contact' | null;

interface FooterSectionProps {
  settings: SiteSettings;
  activeModal?: LegalModalKind;
  onOpenModal?: (kind: LegalModalKind) => void;
  hideFooter?: boolean;
}

export const FooterSection: React.FC<FooterSectionProps> = ({
  settings,
  activeModal,
  onOpenModal,
  hideFooter = false,
}) => {
  const [internalModal, setInternalModal] = useState<LegalModalKind>(null);
  const legalModal = activeModal !== undefined ? activeModal : internalModal;
  const setLegalModal = onOpenModal ?? setInternalModal;

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactTopic, setContactTopic] = useState('General Inquiry');
  const [contactMessage, setContactMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSent, setContactSent] = useState(false);

  const handleOpen = (kind: LegalModalKind) => {
    if (kind === 'contact') {
      setContactError(null);
      setContactSent(false);
    }
    setLegalModal(kind);
  };

  const handleSubmitContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError(null);
    setSending(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactName.trim(),
          email: contactEmail.trim(),
          topic: contactTopic,
          message: contactMessage.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setContactError(data.error || 'Could not send your message. Please try again.');
        return;
      }
      setContactSent(true);
      setContactName('');
      setContactEmail('');
      setContactTopic('General Inquiry');
      setContactMessage('');
    } catch {
      setContactError('Network error while sending your message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {!hideFooter && (
        <footer className="border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white/70 dark:bg-[#0C0E12] mt-10 pb-20 md:pb-8">
          <div className="max-w-[1320px] mx-auto px-4 py-8 flex flex-col items-center text-center gap-4">
            <nav
              aria-label="Footer navigation"
              className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-zinc-600 dark:text-zinc-400"
            >
              <button
                type="button"
                onClick={() => handleOpen('privacy')}
                className="hover:text-[#C8641B] dark:hover:text-[#EE8B42] transition-colors inline-flex items-center gap-1.5"
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Privacy Policy</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpen('terms')}
                className="hover:text-[#C8641B] dark:hover:text-[#EE8B42] transition-colors inline-flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Terms of Service</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpen('contact')}
                className="hover:text-[#C8641B] dark:hover:text-[#EE8B42] transition-colors inline-flex items-center gap-1.5"
              >
                <Heart className="w-3 h-3 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
                <span>Contact Us</span>
                <Heart className="w-3 h-3 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
              </button>
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#C8641B] dark:hover:text-[#EE8B42] transition-colors inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sitemap</span>
              </a>
            </nav>

            {settings.footerDisclosure && (
              <p className="max-w-2xl text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {settings.footerDisclosure}
              </p>
            )}

            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {settings.copyrightText}
            </p>
          </div>
        </footer>
      )}

      {legalModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={() => setLegalModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              legalModal === 'privacy'
                ? 'Privacy Policy'
                : legalModal === 'terms'
                ? 'Terms of Service'
                : 'Contact Us'
            }
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-6 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {legalModal === 'contact' && (
                  <span className="w-9 h-9 rounded-xl bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42] flex items-center justify-center">
                    <Mail className="w-4 h-4" aria-hidden="true" />
                  </span>
                )}
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                    {legalModal === 'privacy'
                      ? 'Privacy Policy'
                      : legalModal === 'terms'
                      ? 'Terms of Service'
                      : 'Contact Us'}
                  </h3>
                  {legalModal === 'contact' && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Creator credits, sponsorships, support &amp; inquiries
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {legalModal === 'privacy' && (
              <div className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 space-y-2.5">
                <p>
                  Popaholics TV respects visitor privacy. Video preferences, saved libraries, and theme choices are stored locally in your browser without requiring account registration.
                </p>
                <p>
                  Embedded videos are streamed directly from YouTube and subject to YouTube&apos;s privacy terms. Aggregate view and ad impression counters track anonymous counts only.
                </p>
              </div>
            )}

            {legalModal === 'terms' && (
              <div className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 space-y-2.5">
                <p>
                  All curated skincare, extraction, and spa videos are embedded via official creator players and remain the intellectual property of their respective channel owners.
                </p>
                <p>
                  Sponsored placements and product recommendations are clearly labeled &ldquo;Sponsored&rdquo; and may include affiliate links as disclosed in the site footer.
                </p>
              </div>
            )}

            {legalModal === 'contact' && (
              <div className="space-y-4">
                {contactSent ? (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-5 text-center space-y-2.5">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                      Message Sent Successfully
                    </h4>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      Thank you for reaching out to Popaholics TV. Our editorial team will review your inquiry and reply shortly.
                    </p>
                    <button
                      type="button"
                      onClick={() => setContactSent(false)}
                      className="min-h-[36px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold"
                    >
                      Send Another Message
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitContact} className="space-y-3">
                    {contactError && (
                      <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl px-3 py-2">
                        {contactError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="contact-name"
                          className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1"
                        >
                          Full Name *
                        </label>
                        <input
                          id="contact-name"
                          type="text"
                          required
                          minLength={2}
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="Jane Doe"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="contact-email"
                          className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1"
                        >
                          Email Address *
                        </label>
                        <input
                          id="contact-email"
                          type="email"
                          required
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="contact-topic"
                        className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Subject
                      </label>
                      <select
                        id="contact-topic"
                        value={contactTopic}
                        onChange={(e) => setContactTopic(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                      >
                        <option value="General Inquiry">General Inquiry</option>
                        <option value="Advertising & Sponsorships">Advertising &amp; Sponsorships</option>
                        <option value="Creator Credit / Content Removal">Creator Credit / Content Removal</option>
                        <option value="Technical Support">Technical Support</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="contact-message"
                        className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Message *
                      </label>
                      <textarea
                        id="contact-message"
                        rows={4}
                        required
                        minLength={10}
                        value={contactMessage}
                        onChange={(e) => setContactMessage(e.target.value)}
                        placeholder="Write your message here..."
                        className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setLegalModal(null)}
                        className="min-h-[40px] px-4 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={sending}
                        className="min-h-[40px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                      >
                        {sending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{sending ? 'Sending...' : 'Send Message'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
