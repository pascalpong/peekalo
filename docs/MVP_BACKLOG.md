# Peekalo MVP implementation backlog

Prepared 15 October 2026. Feature checklist; unchecked items remain unfinished even when part of a shell exists. Product rules and sources live in [the plan](PEEKALO_PLAN.md); execution order and actual verification live in [the build board](BUILD_BOARD.md). The mobile/web foundation is complete with iOS simulator and physical Android startup verified. Local photo/video shutter, review, Retake and Discard are implemented. The user confirms matching preview/photo framing and hold/release video recording with playback on Samsung; earlier photo capture and Retake are also confirmed. Duration, audio, lifecycle/permission, front-camera and physical iOS evidence remain pending. A local prototype does not complete the server/security/device checks below.

## First-release pricing — D-31, 11 December 2026

One free tier includes all currently implemented features with the existing three-active-moment and reveal rules. Defer Plus, nine-slot upgrades, paid cosmetics and billing. Complete the existing Android/web deployment, operations and device gates; this decision does not mark them verified.

## Current redesign — D-29, 19 November 2026

- [x] MARKETING-02 (D-32): rebuild the marketing homepage with animated opaque panes around the existing local sample, public artwork, profile/Chats illustrations and accurate free/Android-first copy. Marketing-only verification and hosted status are on the build board; signup, participant admission and app release gates remain separate.
- [x] MARKETING-05 (D-32 follow-up): put the card video behind the hero and remove its separate chapter; add card fan/re-stack, depth tilt, sheen and staggered entrances, preserving reveal behavior and independent pause/preference controls. Actual verification is on the build board.
- [x] MARKETING-04 (D-32 correction): replace the rejected eye/lens video and poster with a locally rendered animation of the exact canonical paired-card mark. Preserve playback preferences/controls; hosted status and validation are on the build board.
- [x] MARKETING-03 (D-32 follow-up): add actual public video in an expanding scroll chapter below the hero, with viewport/tab-aware muted playback, persistent manual pause and reduced-motion/data-saver poster defaults. Lifecycle and browser evidence plus hosted status are on the build board.

Implemented locally; hosted rollout, remaining device evidence and distribution gates are tracked on the build board. The [product plan, section 4.1](PEEKALO_PLAN.md#41-profile-and-conversations-redesign--19-november-2026) owns the detailed flow and acceptance checks. Complete the remaining verification before the next Android distribution candidate.

- [x] RD-01: inventory/reuse existing profile, grant and social code; implement safe own/visitor contracts, private provisional access counts, separate owner-preview authorization and screen flow in the Veil style. Local SQL/handler/delivery evidence is on the board. Count meaning/public visibility remain provisional P-08; hosted rollout is separate.
- [x] RD-02: implement native own/visited profiles, three-column hidden grid, private provisional access counts, per-card audience controls, separate owner preview and safe public-web alignment. Local SQL/native lifecycle and layout evidence is on the board; cross-surface/physical-device verification remains RD-04.
- [x] RD-03: conversation-first Chats, reachable independent direct media requests, identity-verified thread Camera preselection and retry-safe references to existing owner moments. Preserve separate conversation/media permissions, moderation and comments; local source/authorization evidence is on the board. Runtime/device integration remains RD-04.
- [ ] RD-04: local candidate passes 871 workspace tests, 136 generated local HTTP assertions, native/browser inspection and Android release-mode compilation. Finish actual Samsung capture/send/receive/photo/video/audio/lifecycle, larger-text visual and hosted single-use-link checks on the coordinated candidate. Physical iOS, signing and policy/operations gates remain separate; exact evidence is on the board.

## Milestone 1: prove the central behavior

- [ ] VEIL-01: approved D-27 source implementation and workspace checks pass across native, product web and marketing. Browser design checks pass. Native visual verification and rollout are pending on the build board.

- [x] WEB-SPLIT-01: D-23 separate marketing website (`apps/site`, port 3100) and product web app/API (`apps/web`, port 3101), shared `@peekalo/design`/`@peekalo/web-ui`, configured cross-app links and compatible redirects. Locked install, workspace checks, both production builds/native JS exports, origin/proxy regression and production browser/HTTP checks pass. Both Linux ARM64 standalone container build/smoke checks pass; hosted CI/AMD64 and Free public-preview evidence are now recorded under HOST-01 on the build board. Keep origins configured on both servers, waitlist closed and paid hosting deferred.
- [x] BRAND-02 (D-33): approved playful eyes-in-glass master applied to the existing lockup, all canonical exports and hero film/poster. Full CI, both Linux container checks, native JS exports and local/live browser asset checks pass; both Free sites are live. Installed native launcher rollout still requires a rebuilt binary and physical-device evidence.
- [x] BRAND-01: D-22 canonical logo artwork across native/web, including full wordmark, camera/account/footer/reveal, and common launcher/favicon mark. Generated-asset checks, lint/types, exports/build, production browser and running iOS simulator checks pass. Native launcher binary rollout and physical-device/live-camera contrast remain pending separately.
- [x] FND-02: apply the D-21 shared dark/lime design foundation through `@peekalo/design` to native Inbox/Profile/account/sample surfaces and the web homepage/profile/viewer. Workspace checks, native exports, web builds, production browser layouts and rebuilt iOS simulator screens pass. Modal safe-area correction also passes mobile lint/types and visual checking. Physical-device appearance and live native account/sharing checks remain pending separately on the board.
- [ ] HOST-01: Free Singapore product/API and marketing services are live; product is updated to `1c15e2f` and marketing to `f0b0dd9`, with full GitHub checks and both AMD64 container builds/Free smoke profiles passing. Actual `/api/health` readiness paths are now saved on both services; 30 public checks and 71 hosted sharing assertions pass after deployment. Hosted Google sign-in verifies physical native connectivity, and hosted Samsung photo capture/private upload/link creation/Chrome reveal-hide now pass after the loading fix. A short Samsung camera video now passes hosted private upload/link creation and user-confirmed Chrome playback with sound, release/hide/audio stop and resume. A generated ten-second clip additionally passes actual Free Render processing, complete protected range delivery and decode (HOST-07). Autonomous Samsung native-event checks now verify captured-video first-frame/progression, release pause, nonzero-position resume and Home interruption under separate owner-granted recipient accounts (HOST-08); independent audibility/content-quality, captured full-duration/capacity and the proposed extended shutdown setting remain pending; hosted direct-photo upload, Inbox acceptance and user-confirmed correct-photo reveal/release-hide now pass on one Samsung using isolated app accounts; paid hosting stays deferred.
- [x] HOST-02: 71 hosted sharing assertions pass, including generated photo/video delivery and strict revocation during a valid grant. Sanitized latency is recorded on the build board; authorization, two-second slices and ten-second totals are unchanged. Client-visible viewing time and realistic maximum/concurrent-video capacity remain separate evidence.
- [x] HOST-09: bounded hosted Android maximum-hold video verification. An eleven-second shutter hold stops automatically with a measured 9.542-second capture; private hosted normalization and native rendering/nonzero-position resume pass, alongside generated ten-second admission/retry and delayed-loading recovery. The fresh normalized clip is nearly black; a separately preserved 9.534-second nonblank camera draft passes hosted processing/decode and protected native progression through 4.726 seconds. The user explicitly confirmed that the preserved clip’s picture and sound were correct. Final diagnostics are removed, the disposable QA account is cleaned up, the sender login is restored, and all 147 mobile tests/script checks pass. Exact-ten-second camera-file, ten-second visible playback, realistic load/capacity, release-build and physical iOS evidence remain separate; see the build board. Next: remaining Android device/privacy checks in a separate chat.
- [x] Bound upload admission before body buffering, cap/read deadline and upstream timeout, recover expired uploading reservations with attempt-fenced transitions/Storage paths. New migration is deployed; upload/SQL/HTTP regressions and hosted fixtures pass. REL-05 adds locally verified distributed abuse controls and bounded orphan/failed-job maintenance; ordered hosted rollout, schedules/alerts and actual recovery/capacity gates remain open.
- [ ] APP-TEST-01: isolated local email signup/confirmation/login/username/sign-out (ten assertions) and local sharing (71 assertions) pass. Hosted Google testing is configured and routes to the expected client/callback. Android APK build/install, USB reverse connections and native startup pass on Samsung; native local signup/confirmation/login/username now pass with user and backend evidence. Native photo capture/upload/link creation pass with user and private-storage evidence; Android Chrome photo reveal and local direct-photo recipient delivery/acceptance/reveal/hide/exhaustion also pass on the physical Samsung (two isolated app accounts, one device). Direct native video upload/recipient acceptance, playback with sound, release/hide/resume and 10,000 ms exhaustion also pass on the same Samsung. The automatic recording stop around ten seconds is user-confirmed. Native password recovery also passes on the Samsung: request, captured email/callback, user password update, old-password denial, new-password login and replay rejection without replacing the normal login. Hosted Google browser sign-in, native callback and signed-in profile loading now pass on Samsung. Google cancellation left the app signed out, and a subsequent retry succeeded on the same device. Release cold-link, exact duration, interruption and physical iOS tests remain pending. Public signup SMTP/domain remains pending.
- [x] Implement PHOTO-01 local fixture reveal on mobile/web: hold/release/cancel, cumulative ten-second allowance, countdown/exhaustion, keyboard and one-second accessible alternative. Runtime-only demo; server/device criteria below remain separate.

- [x] Clarify the maximum-three rule: D-25 confirms three active moments per account and deleting one frees a slot. Anonymous globally single-use links and chosen-account native sharing remain confirmed.
- [ ] Set up Expo development builds and the restricted web viewer using sample media.
- [ ] Complete physical verification of default Camera, tap-to-photo and hold/release video with automatic stop at ten seconds. Samsung photo framing and video recording/playback are user-confirmed; exact duration, audio and physical iOS checks remain pending.
- [x] Implement local photo/video capture, review, Retake/Discard and app-cache drafts. Tap takes a photo; a 300 ms hold starts video, release stops it, and native `maxDuration` plus a JavaScript fallback stop at ten seconds. Video review has play/pause.
- [x] Implement first-use microphone permission on hold, followed by a new hold to record after permission is granted. Denial/recovery still needs physical verification.
- [x] Implement consistent centered portrait 9:16 preview/review framing and photo cropping, with dark extra space on taller screens. Fixed top logo and center navigation button remain.
- [x] Pass 31 local tests: ten photo-session, fourteen video-session and seven framing tests; mobile lint and TypeScript pass. This is local implementation evidence.
- [ ] Complete photo/video Retake/Discard, front-camera and lifecycle verification on physical Android and iOS, including leaving the screen or backgrounding during preparation, capture, recording and review; stale results must not reopen review. Confirm best-effort cache cleanup and document failures without claiming byte erasure.
- [ ] Complete consistent 9:16 framing and fixed-logo verification on physical devices (Samsung preview/photo framing confirmed); use difference blend only where reliable, with a readable fallback. Physical iOS evidence remains pending.
- [ ] Bottom navigation: Chats (redesigned Inbox) left, prominent Camera button in the center, Profile right; tapping Camera opens the in-app camera.
- [ ] Allow sharing only from in-app captures; no gallery, photo-library or file import actions or permissions.
- [ ] Review/retake/discard capture, then select recipient accounts or create a single-use link. Photo/video review and connected recipient/link actions are implemented; REL-02 adds retained Profile controls and authoritative allowance checks. See the board for actual device/hosted evidence.
- [ ] Handle camera/microphone denial and recording interruptions; do not send partial captures or auto-save to the photo library.
- [x] Implement a server ledger per account-or-guest identity/post with a 10,000 ms maximum allowance. All four migrations are deployed to the dedicated development project; the disposable PostgreSQL suite and 64 live HTTP/Auth/Storage assertions pass under SUPABASE-01.
- [x] Prototype atomic, idempotent leases and conservative accounting across holds/devices. PostgreSQL tests cover single-winner claims, access-path retry scope, competing sessions, exhaustion and revoke/expiry lock races; physical-device behavior remains separate.
- [ ] Test press, hold, release, cancellation, expiry, keyboard/screen-reader interaction and visible countdown.
- [ ] Test a photo and a <=10-second video; stop both video and audio when hidden.
- [ ] Verify clear media never appears before protection and authorization are ready.
- [ ] Measure first-load overhead and latency; choose lease granularity and wording.
- [ ] PRIVACY-02: finish Android OS screenshot/recording and capture lifecycle checks on a physical device. Android camera/review focus-loss handling is corrected; 161 mobile tests and full workspace checks pass. Debug/release-mode QA APK builds omit storage/library permissions, retain camera/microphone permissions and preserve screen-capture blocking; release-mode uses the local debug certificate. Samsung bundled-JS release-mode playback/pattern/tone and progress/lease-gated ADB screenshot/recording tests now pass (recording begun before and during reveal); all sampled inner-card capture frames are black. Debug permission recovery, sixteen camera/cache cases and a lock interruption with 4.0 seconds remaining also pass. On Samsung / Android 17, the received-moment window has FLAG_SECURE and the user confirmed the hardware screenshot shortcut was blocked while hidden. The user also confirmed black/blocked Samsung screen recording of the same hidden screen. The user confirmed a blank/covered Recent apps preview from the hidden screen. Timed generated-video tests additionally verify Home and notification-shade interruptions stop audio and return hidden before allowance exhaustion (6.0 and 2.0 seconds remained). The user additionally confirmed that Side + Volume Down was blocked/black while a generated photo pattern was visible on the standard release-mode QA build. Samsung recorder started from Home then entering Privacy QA is a confirmed failure: the actual colored generated photo appears in saved playback. The native startup/resume protection candidate also failed the exact saved-recording retest. The subsequent recording-visibility guard now has user-confirmed blocking by its message for that Home-start sequence and reported normal viewing after recording stops. This is Samsung-specific mitigation evidence, not universal capture prevention. The user also confirms a covered/black Recent apps thumbnail after the generated photo appeared; return is hidden with 2.0 seconds remaining, matching 8,000 ms allocated. Permission-prompt → Home → return now passes two cold Debug recovery runs after preserving the original touch stream when the native cover cancels a gesture; first camera-switch input, fresh video and Discard/cache cleanup pass. Physical Home interruption during a successful late photo crop now verifies stale-result rejection, cache cleanup and fresh photo recovery. Full workspace checks (200 mobile tests), nine native JVM tests and the standard release-mode build pass. Real-call interruption, exact brief mode-readiness interruption, distribution-signed builds and physical iOS evidence remain pending.
- [ ] Verify the selected Expo/iOS package on a physical iPhone in a release build.
- [ ] Record limitations and product wording; web is capturable after reveal.

Acceptance examples:

| Scenario | Required result |
| --- | --- |
| Tap the shutter | Capture a photo and review the same centered 9:16 composition shown in preview. |
| Hold the shutter for 300 ms, then release | Record video while held, stop on release and open local video review with play/pause. |
| First video hold needs microphone permission | Request access, then require a new hold to record; never begin recording after the original gesture ends. |
| Hold the shutter beyond ten seconds | Native duration cap and JavaScript fallback stop recording; verify actual file duration on device. |
| Navigate away or background during photo capture or video preparation/recording | Stop/cancel recording, do not reopen review with a late result and attempt temporary-file cleanup. |
| Retake/discard a local photo or video | Clear the draft and attempt app-cache file deletion; do not save to the photo library. |
| Hold for about 2 seconds, release, hold again | Continue from the authoritative remaining allowance; no new 10-second grant. |
| Hold a web card, then release | Show media in a full-viewport overlay while revealed; return to the same blurred card and scroll position on release, retaining the remaining allowance. |
| Reload/reinstall/open another device in the app | Same account/post balance. |
| Reload guest web viewer | Same guest/post balance while the cookie persists. |
| Clear cookies / use another browser | Cannot reclaim the used link; original guest loses resumption if its cookie is lost. |
| Two visitors hold an unclaimed link simultaneously | One atomic claim succeeds; the other visitor is denied. |
| Open in app after guest web claim | Cannot reclaim/transfer that link in v1; separately granted native access remains separate. |
| Two devices reveal simultaneously | One active session; total granted time cannot exceed 10,000 ms. |
| Retry the same lease request | Same result; no duplicate charge or grant. |
| Lose network, kill app, or miss release | Cover at lease expiry; no automatic refund that mints extra time. |
| Clock changes | Local wall-clock changes do not extend the reveal. |
| GET link / social unfurl | Safe preview only; no budget consumed. |
| Exhausted budget through a second share link | Still exhausted for that account/post. |
| Malicious viewer saves already received bytes | Documented platform limitation; never presented as prevented by the timer. |

## Milestone 2: private upload and sharing

Development implementation includes authenticated private upload/normalization, protected links, accepted recipient grants, a transactional cumulative ledger and owner revocation. SUPABASE-01 applies all four migrations and passes 64 live backend assertions with generated fixtures through the local production gateway. Unchecked end-to-end/beta criteria below still require their full acceptance evidence; general signup email and physical native sharing remain pending; HOST-02 now passes 71 hosted assertions.

- [ ] Native email verification, recovery and username/profile; server-issued anonymous web cookie, no guest login requirement. REL-01 prepares isolated confirmation/resend/cold-verifier callbacks and native Apple login alongside Google; local source/integration evidence is on the board. Domain/SMTP delivery, intended Google audience, Apple provider/signing/relay and distribution-signed real-domain cold callbacks remain required.
- [ ] Reserve upload slots atomically; enforce the selected three-item policy. REL-02 implements D-25 and verifies concurrent reservations/deletion/retry in disposable PostgreSQL plus isolated local HTTP integration; hosted rollout and device controls verification remain pending.
- [ ] Native camera capture only, private staging upload of those captures and safe progress/retry states; no gallery, photo-library or file imports.
- [ ] Trusted type/size/dimensions/duration checks and resource-limited processing.
- [ ] Normalized media, metadata removal, separate heavily blurred preview/poster.
- [ ] Failed-job cleanup, retry idempotency, moderation-before-publish state.
- [ ] Capture-to-share progress: recipient delivery or usable link only after processing/moderation succeeds.
- [ ] Private clear-media delivery; no unrestricted recipient/guest read policy on storage.
- [ ] Explicit owner-created post-recipient grants; no native forwarding of reveal rights.
- [ ] Expiring/revocable hashed share tokens, atomic single-viewer claims and explicit web-sharing disclosure.
- [ ] Claimed/exhausted/expired/revoked state handling; retries cannot reopen a consumed link.
- [ ] Universal Links / App Links on an actual domain with release association files.
- [ ] No clear media in public HTML, social cards, thumbnails, logs or notifications.

Meaningful backend/security checks:

- [x] Run actual migrations and populated request-key backfill in disposable local PostgreSQL without remote credentials; include claims, grants, budgets, configured quota, permissions and deterministic lock-contention regressions in `pnpm check`.
- [x] Verify canonical and alias link-creation request keys keep their original revoked result after replacement; a retry cannot mint a fresh claim. Historical alias keys preceding migration 004 were never stored.
- [ ] Two simultaneous uploads cannot create a fourth reserved/published post.
- [ ] A forged MIME type or over-ten-second video is rejected server-side.
- [ ] Guessing post IDs or storage paths cannot reveal media.
- [ ] User A cannot read User B's private settings, budgets or messages.
- [ ] New media/range requests fail after lease expiry, link revocation or takedown.
- [ ] Revocation does not claim to erase bytes already delivered.
- [ ] Owner previews are scoped to the owner; client-supplied IDs cannot grant exemption.
- [ ] Pending or declined direct-share requests cannot reveal via API, even when a recipient grant row already exists.
- [ ] Replacing clear media cannot silently reuse the old post's identity/ledger.

## Milestone 3: minimal social features

REL-06 implements these native social features locally, with generated authorization/lifecycle/recovery evidence recorded on the build board. Unchecked acceptance below retains the hosted rollout, actual operator/contact and signed-device requirements; local source tests do not close those gates. Generic push remains optional.

- [ ] Username lookup, chosen-recipient sharing and received moments/requests reachable from conversation-first Chats (D-29/RD-03).
- [ ] Instagram-style own/visited profile with a three-column grid and maximum three active hidden media cards (D-29/RD-02). REL-02 implements real own/public inventories using opaque placeholders, owner deletion and link/recipient controls; reuse those behaviors and verify the redesigned journey separately.
- [ ] Flat comments; author deletion, post-owner removal, reports and rate limits.
- [ ] 1:1 conversations with first-sender accept/decline, text messages and owner-sent existing-post references.
- [ ] Durable storage, private realtime update signals and authorized data fetches.
- [ ] No chat attachment path that bypasses the media/post policy.
- [ ] Block enforcement for identified accounts across feed, direct reveals, comments, chat and existing realtime sessions; state anonymous-link limitation.
- [ ] Generic push notifications only after core chat works.
- [ ] Empty, loading, processing, failed, expired, revoked and exhausted states.

## Milestone 4: beta and release

- [ ] MKT-01: publish the prelaunch marketing site after review. Dark landing page, original ten-second cinematic hero, labelled local reveal demo, privacy notice and consent-based waitlist integration are implemented locally in the separate `apps/site` website (D-23); profiles/private viewing remain in `apps/web`. The original marketing work was implemented on 20 October; MKT-02 records that motion evidence. Apply the new waitlist migration, verify a real Supabase HTTP insert/duplicate, connect a working private contact/removal route using branded email after domain choice, update the notice and enable collection only after those checks. Free public hosting is live under HOST-01 with collection closed; remaining signup/contact/storage work still blocks waitlist launch.

- [ ] Filtering/moderation queue, restricted operator access and published contact. Pascal confirmed support/moderation ownership on 11 December (D-30); monitored contact addresses, coverage/escalation and his restricted operator account remain to configure. REL-03 implements manual pre-publication moment/username approval, restricted audited review, takedown and account suspension. Actual verification and remaining contact/operator/rollout gates are on the build board.
- [ ] Report post/comment/message/user; responses and takedowns actually work. REL-03 covers moments/accounts and identified-account blocks; REL-06 must extend authorized report targets and bilateral block enforcement to durable comments/chat.
- [ ] Terms acceptance, privacy/terms/support pages, age and country decisions. REL-04 adds matching draft resources, explicit versioned acceptance and a closed publication gate. Operator/contact/age/country confirmation, reviewed published copy and operational evidence are still required.
- [ ] In-app deletion and external deletion request route; cleanup and retention policy. REL-04 source implements verified confirmation, atomic disabling, durable private Storage/Auth/provider cleanup, receipts, bounded safety expiry and backup suppression guards; local verification and release dependencies are on the build board. Hosted rollout, monitored scheduling/restore evidence, Apple/browser/provider and signed-device gates remain open.
- [ ] App Privacy/Data safety disclosures match the app and installed SDKs.
- [ ] Check current social-app child-safety and store requirements for the selected audience.
- [ ] Physical-device tests: recording started before reveal and during it, mirroring/sharing, screenshot shortcuts, interruptions, Control Center, app switcher, orientation, navigation and repeated mounts.
- [ ] Camera/microphone permission-denied tests; no photo-library access requested for the capture-only sharing flow.
- [ ] Clear-media cache/storage checks, telemetry redaction, no protected-screen session replay. REL-07 corrects the Android received-photo network disk-cache path in source and adds pinned-native-adapter regressions; physical generated-only cache/decode/latency and historical-cache assessment remain pending. See the build board for artifact identities and limits.
- [ ] Separate staging/production, migration rollback, backup/restore and failed-worker recovery. REL-05 source adds exact-backend/environment/serving guards, bounded retry maintenance, admin-only writer settlement and monotonic recovery checkpoints. Generated isolated snapshot/actual migration rollback/reapply drills pass; actual separate production setup, provider/offsite inventory/restore and complete latest recovery evidence remain gates.
- [ ] Alerts for crashes, worker failures, abnormal link traffic and spending. REL-05 packages the maintenance runner, five/fifteen-minute scheduler templates, aggregate worker/abuse watchdog and redacted failure hooks. Actual scheduler deployment, dead-man/recipient delivery and provider crash/traffic/spend alert configuration remain unverified; no purchases/upgrades are authorized.
- [ ] Signed release builds and reviewer/test accounts with non-sensitive sample media.
- [ ] TestFlight / Play test tracks; recruit Play closed testers if applicable.
- [ ] Recheck privacy mitigations after native SDK updates and before each release.

## Deferred work

Followers, group chat, calls, chat media attachments, Stories/Reels, algorithmic discovery, likes/bookmarks, editing/filter tools, video trimming editor, payments, DRM, E2EE, recipient-restricted external links, post-claim browser/app handoff, watermarking, human identity verification, full web social features, and custom development skills.
