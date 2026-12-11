import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { Icon } from '@peekalo/web-ui/icons';
import { BrandLogo, BrandMark } from '@peekalo/web-ui/brand';
import { CinematicStage } from '../components/cinematic-stage';
import { MarketingDemo } from '../components/marketing-demo';
import { HeroVideo } from '../components/hero-video';
import { WaitlistForm } from '../components/waitlist-form';
import { getPublicConfig } from '../lib/public-config';
import styles from './marketing.module.css';

export const dynamic = 'force-dynamic';

const title = 'Made for your people.';
const description = 'Capture a little moment. Choose your people. Hold to reveal for up to ten seconds total. Peekalo’s first release is free.';

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title: 'Peekalo · ' + title, description, type: 'website' },
  robots: { index: false, follow: false },
};

export default function HomePage() {
  const { waitlistEnabled, appOrigin } = getPublicConfig();

  return <div className={styles.site}>
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="Peekalo home"><BrandLogo /></Link>
      <nav aria-label="Main navigation" className={styles.nav}>
        <a href="#how-it-works" className={styles.navText}>How it works</a>
        <a href="#questions" className={styles.navText}>Questions</a>
        <a href="#early-access" className={styles.navCta}>Meet Peekalo <Icon name="arrow" /></a>
      </nav>
    </header>

    <main id="main">
      <section className={styles.hero} aria-labelledby="hero-title">
        <HeroVideo className={styles.heroVideo} src="/marketing/veil-cards.mp4" poster="/marketing/veil-cards-poster.webp" />
        <div className={styles.heroShade} aria-hidden="true" />
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>A little glimpse. A little closer.</p>
          <h1 id="hero-title"><span>Made for</span><br /><span>your people.</span></h1>
          <p className={styles.heroDescription}>The little things you had to show them.<br />Capture. Choose. Hold to reveal.</p>
          <a className={styles.primary} href="#try-a-peek"><span>Take a peek</span><span className={styles.primaryArrow}><Icon name="arrow" /></span></a>
        </div>
        <CinematicStage><MarketingDemo /></CinematicStage>
        <div className={styles.heroFoot}>
          <span>Camera moments, shared closer.</span>
          <span>Free first release <span aria-hidden="true">↗</span> Invited beta · 18+</span>
        </div>
      </section>

      <div className={styles.featureRail} aria-label="Peekalo at a glance">
        <span><Icon name="eye" />Hidden until you hold</span>
        <span><Icon name="clock" />10 seconds total</span>
        <span><Icon name="lock" />You choose who sees</span>
      </div>

      <section className={styles.story} aria-labelledby="story-title">
        <div className={styles.storyIntro}>
          <h2 id="story-title">Life happens<br />in little glimpses.</h2>
          <p>The blurry laugh. The coffee break.<br />The thing only they would get.</p>
        </div>
        <figure className={styles.storyImage}>
          <Image src="/marketing/after-hours.webp" alt="Generated public artwork of adult friends laughing on a city street at dusk" width={1600} height={900} sizes="(max-width: 720px) 100vw, 92vw" unoptimized />
          <div className={styles.storyOverlay} aria-hidden="true"><span>For the<br />you-had-to-be-there.</span><BrandMark /></div>
          <figcaption>Public, generated marketing artwork.</figcaption>
        </figure>
        <div className={styles.storyBottom}><span>A moment doesn’t have to be a whole post.</span><a href="#how-it-works">Here’s how it works <Icon name="arrow" /></a></div>
      </section>

      <section className={styles.how} id="how-it-works" aria-labelledby="how-title">
        <div className={styles.sectionHeading}>
          <p className={styles.eyebrow}>From your camera to their hands</p>
          <h2 id="how-title">A small moment.<br />Three simple moves.</h2>
        </div>
        <ol className={styles.steps}>
          <li>
            <span className={styles.stepNumber}>01</span>
            <h3>Catch it.</h3>
            <p>Tap for a photo. Hold for a video up to ten seconds. Every moment starts in Peekalo’s camera.</p>
            <span className={styles.stepSymbol} aria-hidden="true"><span className={styles.shutter} /></span>
          </li>
          <li>
            <span className={styles.stepNumber}>02</span>
            <h3>Pick your people.</h3>
            <p>Send to chosen accounts, or make a single-use link. The first person to deliberately reveal claims it.</p>
            <span className={styles.stepSymbol} aria-hidden="true"><Icon name="link" /></span>
          </li>
          <li>
            <span className={styles.stepNumber}>03</span>
            <h3>Let them peek.</h3>
            <p>Hidden by default. Hold to reveal, release to hide. Up to ten seconds total, shared across holds.</p>
            <span className={styles.stepSymbol} aria-hidden="true"><Icon name="eye" /></span>
          </li>
        </ol>
      </section>

      <section className={styles.together} aria-labelledby="together-title">
        <h2 id="together-title">A little space<br />for your kind of close.</h2>
        <div className={styles.featureGrid}>
          <article className={styles.momentsFeature}>
            <div className={styles.miniGrid} aria-hidden="true">
              <span><BrandMark /></span><span><BrandMark /></span><span><BrandMark /></span>
            </div>
            <div className={styles.featureCopy}><span className={styles.featureNote}>Your profile</span><h3>Three moments.<br />All you.</h3><p>Keep up to three active moments. Choose access for each one. Delete a moment when you’re ready to make room.</p></div>
          </article>
          <article className={styles.chatsFeature}>
            <div className={styles.conversationArt} aria-hidden="true">
              <span className={styles.chatBubble}>You had to see this.</span>
              <span className={styles.chatMoment}><BrandMark /><span>A little moment<br /><small>Hold to reveal</small></span><Icon name="clock" /></span>
              <span className={styles.chatReply}>Okay, tell me everything.</span>
            </div>
            <div className={styles.featureCopy}><span className={styles.featureNote}>Your chats</span><h3>The moment starts<br />the conversation.</h3><p>Send a moment and keep talking in Chats. Access stays yours to grant, and recipients accept before viewing.</p></div>
          </article>
        </div>
        <p className={styles.illustrationNote}>Illustrated profile and conversation. Capture, sharing and Chats are in the native app.</p>
        <div className={styles.linkFeature}>
          <span className={styles.linkEmblem}><Icon name="link" /></span>
          <div><h3>One link. One viewer.</h3><p>A friend can open your single-use link in a browser, without an account or app. Opening the preview doesn’t claim it.</p></div>
          {appOrigin && <a href={appOrigin} className={styles.viewerLink}>Web viewer <Icon name="arrow" /></a>}
        </div>
      </section>

      <section className={styles.faq} id="questions" aria-labelledby="faq-title">
        <div><p className={styles.eyebrow}>Good to know</p><h2 id="faq-title">A little<br />more clarity.</h2></div>
        <div className={styles.questions}>
          <details><summary>Is Peekalo free?<span aria-hidden="true">+</span></summary><p>Yes. The first release includes all current features in one free tier, with up to three active moments per account. Deleting a moment frees a slot. That is an active-moment limit, not a daily limit.</p></details>
          <details><summary>Does my friend need the app?<span aria-hidden="true">+</span></summary><p>For a single-use web link, no account or app is needed. The first viewer who deliberately reveals claims the link. Direct sharing to accounts, capture and Chats are in the native app.</p></details>
          <details><summary>Does every hold give me ten seconds?<span aria-hidden="true">+</span></summary><p>No. There is one allowance of up to ten seconds total per viewer identity and moment. Each hold uses some of that same allowance. Release hides the media; it doesn’t reset the timer.</p></details>
          <details><summary>Can someone save what I share?<span aria-hidden="true">+</span></summary><p>Someone may capture or save revealed content, especially in a browser. Viewing limits and hiding on release cannot erase a copy someone has already received. Share with people you trust.</p></details>
          <details><summary>When can I try it?<span aria-hidden="true">+</span></summary><p>We’re preparing a free, invited Android beta for adults in Thailand and Taiwan. iPhone distribution is planned for a later phase. No launch date has been announced.</p></details>
        </div>
      </section>

      <section className={styles.waitlist} id="early-access" aria-labelledby="waitlist-title">
        <div className={styles.closingMark} aria-hidden="true"><BrandMark /></div>
        <p className={styles.eyebrow}>For your people. From your camera.</p>
        <h2 id="waitlist-title">A little closer,<br /><span>soon.</span></h2>
        <p>{waitlistEnabled ? 'Join the list for early-access updates.' : 'A free, invited Android beta is on its way.'}</p>
        <WaitlistForm enabled={waitlistEnabled} />
        <p className={styles.platforms}>Thailand &amp; Taiwan · Adults 18+ · iPhone planned</p>
      </section>
    </main>

    <footer className={styles.footer}>
      <Link href="/" className={styles.brand} aria-label="Peekalo home"><BrandLogo /></Link>
      <p>Little moments. Your people.</p>
      <nav aria-label="Footer">
        <Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/support">Support</Link><Link href="/delete-account">Delete account</Link>
      </nav>
      <span className={styles.copyright}>© 2026 Peekalo</span>
    </footer>
  </div>;
}
