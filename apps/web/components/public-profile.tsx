import type { PublicProfile as PublicProfileContract } from '@peekalo/contracts';
import { BrandMark, Icon } from './icons';
import { Shell } from './shell';
import { SafetyReport } from './safety-report';

export type PublicProfileData = PublicProfileContract;

/** Opaque placeholders: this component never receives a clear-media URL. */
export function PublicProfile({ profile }: { profile: PublicProfileData }) {
  return <Shell><main id="main" className="profile-main public-profile">
    <section className="public-profile-intro" aria-labelledby="profile-name">
      <div className="public-profile-identity">
        <div className="profile-avatar" aria-hidden="true">{profile.username[0].toUpperCase()}</div>
        <div><span className="eyebrow">PUBLIC PROFILE</span><h1 id="profile-name">@{profile.username}</h1><p className="profile-bio">A little shared, personally.</p></div>
      </div>
      <div className="public-profile-count"><strong>{profile.items.length}</strong><span>moments</span><span className="profile-bio">Hidden until the owner shares access with you.</span></div>
      <div className="profile-access">
        <Icon name="lock" />
        <h2>Moments are shared personally.</h2>
        <p className="profile-bio">Ask the owner to send you a moment on Peekalo or share a single-use link.</p>
      </div>
    </section>
    <section className="moments-section" aria-labelledby="moments-title">
      <div className="section-heading"><h2 id="moments-title">Moments <span>{profile.items.length}</span></h2><span className="hidden-label"><Icon name="eye" />Hidden by default</span></div>
      {profile.items.length ? <div className="moment-grid">{profile.items.map((moment, index) => <article className="moment-card public-moment" key={`${moment.createdAt}-${index}`}>
        <span className="moment-top"><span>{moment.kind === 'video' ? 'VIDEO' : 'PHOTO'}</span><Icon name="lock" /></span>
        <span className="moment-center"><BrandMark /><span>Hidden</span></span>
        <span className="moment-bottom"><span>Locked</span></span>
      </article>)}</div> : <p className="profile-bio">No active moments yet.</p>}
    </section>
    <SafetyReport username={profile.username} />
  </main></Shell>;
}
