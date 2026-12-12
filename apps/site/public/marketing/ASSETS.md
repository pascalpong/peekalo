# Marketing sample

## After-hours editorial photograph — 11 December 2026

`after-hours.webp` is a public, non-sensitive, synthetic marketing photograph generated with the built-in image-generation tool for the cinematic marketing redesign. It depicts two fictional adult friends on a city side street at blue hour. It is illustrative artwork, not a real user's capture or evidence of protected delivery. The final WebP is 1600 × 900 pixels and 128,018 bytes. The original generated PNG is retained outside the repository under the tool's generated-images directory; this web export was resized and encoded at quality 83.

Final generation prompt:

> Use case: photorealistic-natural. Asset type: a wide cinematic public marketing photograph for Peekalo, a close-friends camera-sharing app. Create ONE 16:9 candid analogue photograph from a close friend's eye level of two clearly adult friends (late twenties) laughing on a quiet Taipei/Bangkok-style city side street at blue hour. One person is mostly cropped out of frame, like a spontaneous snapshot; the other is naturally laughing rather than posing. Modest casual clothes, realistic imperfect skin, slight spontaneous motion, warm available shop light, rich charcoal shadows and muted warm highlights, tactile fine film grain. Keep the people relatively small in the environment and center-safe so this can crop into wide website sections. The emotional register is an intimate everyday moment between friends, never a glossy fashion advertisement or stock-photo sales image. No devices, screens, readable signage, text, logos, watermark, minors, badges, graphic overlays or borders. Public synthetic illustration only, not a real user capture. Deliver a high-quality landscape photographic asset, not a website mockup.

## Veil homepage and sample

`veil-glass.webp` and `veil-moment.webp` are WebP exports of synthetic artwork generated for the approved Veil prototype with the built-in image generation tool. The former homepage hero depicts two overlapping smoked frosted panes in a charcoal studio. The sample depicts a ceramic cup in soft window light. The sample stays behind a separate opaque cover until the local reveal action. The 11 December cinematic homepage renders opaque decorative panes in CSS with the canonical `BrandMark` adapter; it does not blur a downloaded original or redraw the mark. The historical glass asset is retained but unused; the canonical-card brand film below now appears behind the hero.

## Approved eyes-in-glass mark — 12 December 2026

The human selected `packages/design/assets/brand/source/approved-glass-eyes.png` after iterative built-in image-tool edits: enlarged dark rear-panel > eye, enlarged frosted silver front-panel wink rotated about 30 degrees counterclockwise, with the rear eye tip behind the front glass. This source preserves the exact accepted reference. The built-in image tool removed only the surrounding charcoal backdrop for production; the transparent cutout was trimmed to 872×1341 pixels as `source/mark.png`. The lockup retains the existing wordmark pixels (original source rectangle x=400 through the right edge, full height), composited alongside the new mark at height 490 on the original 1952×499 transparent canvas. No logo lettering was retyped. Density exports, both favicon files and native launcher/adaptive icons derive from these canonical masters.

Final background-extraction prompt (built-in tool, transparent output):

> Remove only the exterior charcoal backdrop from the exact approved Peekalo logo. Return the two overlapping glass panels with both eyes on genuine transparent alpha. Preserve pane shapes, proportions, stagger, frosted rear pane, smoked front pane, dark rear eye, enlarged frosted silver wink tilted 30 degrees counterclockwise, rear eye tip behind the front glass and continuous front rim on top. Preserve interior shading and polished rims; do not erase the dark eye, redesign the mark or add details. No baked checkerboard, stage, text or shadow. Keep the full silhouette.

## Canonical-card hero film — updated 12 December 2026

`veil-cards.mp4` and `veil-cards-poster.webp` replace the rejected optical eye/lens film. The latest homepage places them behind the hero rather than in a separate section, with an offset focal point, readable shading and an independent video control. The foreground interactive card uses CSS fan/re-stack, depth tilt and sheen; it does not change the encoded logo or automate reveals. They animate the exact approved `packages/design/assets/brand/source/mark.png` master (872×1341, with exterior transparency and the approved eyes), keeping the two frosted cards together and preserving their proportions. The whole mark floats and turns gently over a graphite stage with restrained pearl lighting. The background uses shared semantic values; neither the logo nor its individual panes are redrawn.

Reproduce locally with `node scripts/render-brand-film.mjs` (requires FFmpeg and the existing workspace Sharp dependency). FFmpeg renders a silent ten-second 1600×900, 30 fps H.264 loop with fast-start metadata. The updated film is 255,113 bytes. Motion uses a common ten-second period. The WebP poster comes from the finished encoded video's first frame. Intermediate stage/poster files stay in ignored `.cache/brand-film/`. No generative provider, credits, private media or user captures are involved. Actual playback, manual pause and reduced-motion/data-saver defaults remain owned by `HeroVideo`.

## Historical optical film — unused

`a-little-mystery.mp4` and `a-little-mystery-poster.webp` are public, non-sensitive generated marketing assets created on 20 October 2026 through the Higgsfield connector using Wan 2.6. They are abstract brand artwork, not user captures or evidence of app privacy. The generation requested one ten-second, 16:9, 1080p clip and was quoted at 20 credits with that submission capped at 20. The earlier Seedance 2.5 attempt was rejected for its Plus-plan requirement and returned no job.

The source was generated at 1920×1080. Website delivery uses a silent H.264 1600×900 MP4 with fast-start metadata. Unwanted generated lettering was cropped out; the art edge is feathered into a dark canvas. The first five seconds run forward and then backward to form a ten-second loop. The poster comes from the final delivered video. The original provider download remains in ignored local cache rather than source control.

The first 11 December video iteration reused this 1,201,927-byte clip in the scroll chapter. The human then rejected its eye/lens aesthetic in favor of the card logo. It remains as historical artwork, with no homepage or fallback reference. The canonical-card film above is the current delivery asset.

Final video generation prompt:

> A ten-second seamless-loop cinematic website hero background for a mysterious camera-first photo sharing app. One continuous macro slow orbit around a sculptural translucent smoked-glass camera lens shaped like an abstract eye, suspended in a pitch-black charcoal void. Thin electric chartreuse rim light traces the curved lens edges; muted silver reflections and dark green optical caustics drift very slowly over the glass. A narrow slit of light gently opens for a fleeting glimpse of warm blurred bokeh deep inside the lens and closes again, a quiet visual metaphor for a private moment revealed. Premium experimental fashion-film art direction, tactile grain, deep blacks, physically realistic glass and lens optics, restrained minimal composition. Hero object concentrated in the right half with spacious nearly black negative space on the left for white website headline text. Slow controlled dolly and micro parallax, no sudden cuts, no strobing, no rapid flashes. End in matching darkness and orientation for a smooth loop. No text, no letters, no brand logos, no watermarks, no people, no UI, no voice, no music.

## Previous interactive demo photograph

`little-moment.webp` is a public, non-sensitive, AI-generated marketing sample created on 20 October 2026 using the built-in image-generation tool. It is not a person's capture or evidence of protected delivery. The homepage uses a separate existing opaque preview graphic, not a CSS blur applied to this image.

Final generation prompt:

> Use case: photorealistic-natural. Asset type: portrait public sample photograph for Peekalo prelaunch marketing website, a playful photo-sharing app. Create a single candid close-up smartphone-style photograph of a cream-white shaggy small dog with floppy ears and a dark round nose leaning curiously toward the camera, warm sunlit Mediterranean garden courtyard, saturated leafy green background, little butter-yellow flowers, dog's nose slightly comically large due to wide angle, joyful imperfect everyday moment, natural film grain and direct afternoon sunlight, contemporary analog editorial photography, portrait 3:4 composition, face centered with greenery visible above and around the dog. No text, no logo, no watermark, no UI, no frames. This is illustrative generated demo content, no real private media.

The generated PNG was resized to 900 pixels wide and encoded as WebP for web delivery. Bricolage Grotesque is bundled locally in `../fonts/` with its SIL Open Font License; the page makes no font-provider requests.
