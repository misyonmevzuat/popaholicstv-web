import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Globe,
  Heart,
  Info,
  Loader2,
  Mail,
  Scale,
  Send,
  Shield,
  X,
} from 'lucide-react';
import type { SiteSettings } from '../types';

export type LegalModalKind = 'about' | 'privacy' | 'affiliate' | 'terms' | 'contact' | null;

const MANDATORY_FOOTER_DISCLOSURE =
  'As an Amazon Associate I earn from qualifying purchases. Content on this site is for informational purposes only and is not medical advice.';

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

  const modalTitle =
    legalModal === 'about'
      ? 'About Us'
      : legalModal === 'privacy'
      ? 'Privacy Policy'
      : legalModal === 'affiliate'
      ? 'Affiliate Disclosure'
      : legalModal === 'terms'
      ? 'Terms of Service'
      : 'Contact Us';

  const footerNotice =
    settings.footerDisclosure && settings.footerDisclosure.trim().length > 0
      ? settings.footerDisclosure
      : MANDATORY_FOOTER_DISCLOSURE;

  return (
    <>
      {!hideFooter && (
        <footer className="border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white/85 dark:bg-[#0C0E12] mt-2 pb-20 md:pb-8">
          <div className="max-w-[1320px] mx-auto px-4 py-8 flex flex-col items-center text-center gap-4">
            <nav
              aria-label="Footer navigation"
              className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-zinc-600 dark:text-zinc-400"
            >
              <button
                type="button"
                onClick={() => handleOpen('about')}
                className="hover:text-[#C8641B] dark:hover:text-[#EE8B42] transition-colors inline-flex items-center gap-1.5"
              >
                <Info className="w-3.5 h-3.5" aria-hidden="true" />
                <span>About Us</span>
              </button>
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
                onClick={() => handleOpen('affiliate')}
                className="hover:text-[#C8641B] dark:hover:text-[#EE8B42] transition-colors inline-flex items-center gap-1.5"
              >
                <Scale className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Affiliate Disclosure</span>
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

            <p className="max-w-3xl text-xs font-medium leading-relaxed text-zinc-600 dark:text-zinc-300">
              {footerNotice}
            </p>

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
            aria-label={modalTitle}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${
              legalModal === 'contact' ? 'max-w-lg' : 'max-w-2xl'
            } rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-6 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto`}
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
                    {modalTitle}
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

            {legalModal === 'about' && (
              <div className="text-xs sm:text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 space-y-4">
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Popaholics TV · US Dermatological Education &amp; Skincare Media
                </p>
                <p>
                  Popaholics TV is an independent digital skincare publication and curated video community built for readers across the United States who want clear, evidence-based context behind comedone extraction, pore maintenance, acne treatments, and barrier recovery.
                </p>
                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Our Editorial Mission
                  </h4>
                  <p>
                    Alongside satisfying clinical extraction footage, our editorial desk publishes structured Skincare Guides written in plain, trustworthy American English. Every guide explains the biology of the pilosebaceous unit, active ingredient mechanisms, sterile technique boundaries, and when to skip DIY care in favor of a board-certified dermatologist.
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Creator Credit &amp; Educational Scope
                  </h4>
                  <p>
                    All embedded videos remain the property of their respective creators and medical clinics. Nothing published on Popaholics TV replaces a personal clinical evaluation, diagnosis, or prescription plan from a licensed physician.
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Reach Our Editorial Team
                  </h4>
                  <p>
                    For clinical feedback, creator attribution updates, or partnership inquiries, email{' '}
                    <a
                      href="mailto:info@popaholicstv.com"
                      className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                    >
                      info@popaholicstv.com
                    </a>{' '}
                    or use our Contact Us form.
                  </p>
                </section>
              </div>
            )}

            {legalModal === 'affiliate' && (
              <div className="text-xs sm:text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 space-y-4">
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Last Updated: December 12, 2026
                </p>
                <div className="rounded-xl border border-[#E07E33]/35 bg-amber-50/60 dark:bg-[#291E16]/50 p-3.5 text-zinc-800 dark:text-zinc-100 font-medium">
                  As an Amazon Associate I earn from qualifying purchases. Content on this site is for informational purposes only and is not medical advice.
                </div>
                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    1. Amazon Services LLC Associates Program
                  </h4>
                  <p>
                    Popaholics TV participates in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for websites and apps to earn advertising fees by advertising and linking to Amazon.com and affiliated sites.
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    2. How Commissions &amp; Links Work
                  </h4>
                  <p>
                    Throughout our Skincare Guides and Recommended Skincare Tools sections, select product cards and outbound links carry our Amazon Associate tracking tag. If you click an Amazon link and make a qualifying purchase, Popaholics TV may earn a small commission at zero extra cost to you. Product prices and stock availability on Amazon.com change dynamically and are governed solely by Amazon.
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    3. Editorial Independence &amp; Medical Boundary
                  </h4>
                  <p>
                    Our Skincare Guides prioritize ingredient science, non-comedogenic formulation standards, and hygienic extraction safety—not commission rates. Always review full ingredient labels for personal allergies and consult a board-certified dermatologist before introducing active acids, retinoids, or extraction tools into your routine.
                  </p>
                </section>
              </div>
            )}

            {legalModal === 'privacy' && (
              <div className="text-xs sm:text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 space-y-4">
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Last Updated: December 11, 2026
                </p>

                <p>
                  Welcome to PopaholicsTV (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;). We operate the website{' '}
                  <a
                    href="https://popaholicstv.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                  >
                    https://popaholicstv.com
                  </a>{' '}
                  and the PopaholicsTV mobile application (collectively, the &ldquo;Service&rdquo;). This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you visit our website or use our mobile application.
                </p>

                <p>
                  By accessing or using our Service, you agree to the collection and use of information in accordance with this Privacy Policy.
                </p>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    1. Information We Collect
                  </h4>
                  <p>
                    We do not require you to create an account or submit personal identification information (such as your name, address, or phone number) to browse our content. However, certain non-personal and technical data may be collected automatically when you use our Service:
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Log and Usage Data:</strong> Our servers and third-party analytics tools may automatically collect information such as your device&apos;s Internet Protocol (IP) address, browser type, operating system, device model, app version, pages or videos viewed, and the time and date of your visit.
                    </li>
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Cookies and Local Storage:</strong> Our website uses cookies and similar tracking technologies to enhance user experience, remember preferences, and analyze site traffic. Our mobile application may use local device storage (e.g., to save your favorite videos).
                    </li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    2. Amazon Associates Program Disclosure
                  </h4>
                  <p>
                    PopaholicsTV is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites and apps to earn advertising fees by advertising and linking to Amazon.com.
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>As an Amazon Associate, we earn from qualifying purchases.</li>
                    <li>
                      When you click on an Amazon product link on our website or mobile application, you will be redirected to Amazon&apos;s website or mobile app. Amazon and third-party partners may use cookies, pixels, or device identifiers to track the referral for commission purposes. We do not have access to or control over the cookies or data collected by Amazon.
                    </li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    3. Third-Party Services and APIs
                  </h4>
                  <p>
                    Our Service integrates third-party services to display video content and improve functionality. These third parties may collect information used to identify your device in accordance with their own privacy policies:
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">YouTube API Services:</strong> Our website and mobile application display embedded videos using YouTube API Services. By watching videos through our Service, you are also agreeing to be bound by the YouTube Terms of Service (
                      <a
                        href="https://youtube.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        https://youtube.com
                      </a>
                      ) and the Google Privacy Policy (
                      <a
                        href="https://google.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        https://google.com
                      </a>
                      ).
                    </li>
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Google Play Services / Firebase:</strong> Our mobile application utilizes Google Play Services and/or Firebase for app stability, crash reporting, push notifications, and database management.
                    </li>
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Third-Party Advertising &amp; Analytics:</strong> We may use third-party analytics or ad partners that use cookies, SDKs, or Web Beacons to measure traffic and serve relevant content.
                    </li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    4. External Links
                  </h4>
                  <p>
                    Our Service contains links to external websites (such as Amazon.com) that are not operated by us. If you click on a third-party link, you will be directed to that third party&apos;s site or app. We strongly advise you to review the Privacy Policy of every site you visit. We have no control over and assume no responsibility for the content, privacy policies, or practices of any third-party sites or services.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    5. Children&apos;s Privacy (COPPA Compliance)
                  </h4>
                  <p>
                    Our Service is intended for a general audience and is not directed to children under the age of 13. We do not knowingly collect personally identifiable information from children under 13. If you are a parent or guardian and believe your child has provided us with personal data, please contact us immediately so we can take necessary actions to remove such information.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    6. Data Security and Retention
                  </h4>
                  <p>
                    We value your trust and strive to use commercially acceptable means to protect your information. However, no method of transmission over the internet or method of electronic storage is 100% secure, and we cannot guarantee absolute security.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    7. Your Privacy Rights and Choices
                  </h4>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Cookies:</strong> You can choose to disable cookies through your individual browser options.
                    </li>
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Push Notifications:</strong> You can opt out of receiving push notifications from our mobile application at any time by changing the notification settings on your mobile device.
                    </li>
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Data Deletion Requests:</strong> If you have contacted us directly via email and wish to have your correspondence or data deleted, please contact us using the details below.
                    </li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    8. Changes to This Privacy Policy
                  </h4>
                  <p>
                    We may update our Privacy Policy from time to time. Any changes will be posted on this page with an updated &ldquo;Last Updated&rdquo; date. You are advised to review this Privacy Policy periodically for any changes.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    9. Contact Us
                  </h4>
                  <p>
                    If you have any questions, concerns, or requests regarding this Privacy Policy or our data practices, please contact us at:
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Email:{' '}
                      <a
                        href="mailto:info@popaholicstv.com"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        info@popaholicstv.com
                      </a>
                    </li>
                    <li>
                      Website:{' '}
                      <a
                        href="https://popaholicstv.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        https://popaholicstv.com
                      </a>
                    </li>
                  </ul>
                </section>
              </div>
            )}

            {legalModal === 'terms' && (
              <div className="text-xs sm:text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 space-y-4">
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Last Updated: December 11, 2026
                </p>

                <p>
                  Welcome to Popaholics TV (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;). By accessing or using our website (
                  <a
                    href="https://popaholicstv.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                  >
                    https://popaholicstv.com
                  </a>
                  ) and the Popaholics TV mobile application (collectively, the &ldquo;Service&rdquo;), you agree to be bound by these Terms of Service (&ldquo;Terms&rdquo;). If you do not agree to these Terms, please do not use our Service.
                </p>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    1. Use of the Service
                  </h4>
                  <p>
                    Popaholics TV provides curated skincare, extraction, and educational video feeds for informational and entertainment purposes only. You agree to use the Service only for lawful purposes and in a way that does not infringe the rights of, restrict, or inhibit anyone else&apos;s use of the Service. You must be at least 13 years of age to use this Service.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    2. Medical and Skincare Disclaimer
                  </h4>
                  <p>
                    The videos, articles, and product recommendations featured on Popaholics TV are for informational and entertainment purposes only and do not constitute professional medical or dermatological advice. Always seek the advice of a qualified healthcare provider or dermatologist with any questions you may have regarding a medical condition or skin treatment. Never disregard professional medical advice or delay in seeking it because of something you have seen on our Service.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    3. Intellectual Property and Third-Party Content
                  </h4>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Website and App Design:</strong> All original design elements, logos, text, and layout of Popaholics TV are the property of Popaholics TV and are protected by copyright laws.
                    </li>
                    <li>
                      <strong className="text-zinc-800 dark:text-zinc-200">Embedded Videos:</strong> Popaholics TV displays publicly available videos embedded via official YouTube API Services. All embedded videos remain the sole intellectual property of their respective creators and copyright holders. We do not claim ownership over any third-party video content. By watching videos on our Service, you also agree to be bound by the YouTube Terms of Service (
                      <a
                        href="https://youtube.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        https://youtube.com
                      </a>
                      ).
                    </li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    4. Amazon Associates and Affiliate Links Disclosure
                  </h4>
                  <p>
                    Popaholics TV is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites and apps to earn advertising fees by advertising and linking to Amazon.com.
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>As an Amazon Associate, Popaholics TV earns from qualifying purchases.</li>
                    <li>
                      Product prices, availability, and details displayed on Amazon.com are subject to change without notice. Any purchase you make through an affiliate link is strictly between you and Amazon.com.
                    </li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    5. Third-Party Websites and Services
                  </h4>
                  <p>
                    Our Service contains links to third-party websites or services (such as Amazon.com and YouTube) that are not owned or controlled by Popaholics TV. We assume no responsibility for the content, privacy policies, products, or practices of any third-party websites or services.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    6. Disclaimer of Warranties and Limitation of Liability
                  </h4>
                  <p>
                    The Service is provided on an &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo; basis without warranties of any kind, either express or implied. To the fullest extent permitted by law, Popaholics TV shall not be liable for any indirect, incidental, special, consequential, or punitive damages resulting from your access to or use of the Service, or any products purchased through third-party links.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    7. Changes to These Terms
                  </h4>
                  <p>
                    We reserve the right to modify or replace these Terms at any time. Any changes will be posted on this page with an updated &ldquo;Last Updated&rdquo; date. Your continued use of the Service after any such changes constitutes your acceptance of the new Terms.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    8. Contact Us
                  </h4>
                  <p>
                    If you have any questions about these Terms of Service, please contact us at:
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      Email:{' '}
                      <a
                        href="mailto:info@popaholicstv.com"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        info@popaholicstv.com
                      </a>
                    </li>
                    <li>
                      Website:{' '}
                      <a
                        href="https://popaholicstv.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        https://popaholicstv.com
                      </a>
                    </li>
                  </ul>
                </section>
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
