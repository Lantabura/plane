# UI/UX feedback, round 1 (release `lb.6`)

Feedback from a colleague of the owner, scoped with the owner on 2026-12-19/20. Work branch
`lantabura/ui-ux-feedback`.

## Where it applies

The work item **peek view** and the **full work item detail page** (both render the same components:
`components/issues/peek-overview/issue-detail.tsx`, `components/issues/issue-detail/main-content.tsx`). Only the
work item description and the work item attachments. Pages, comments and other editors are out of scope. The
backend is untouched: the `api` image stays the official one.

## A. Drop overlays

Two drop targets exist in the panel: the description editor (red box) and the attachments section (blue box).

- As soon as a file is dragged into the panel (dragenter with `dataTransfer.types` containing `Files`), **both**
  targets show a dashed outline and a caption with what they accept. The target under the pointer is emphasised
  and shows "Drop files here".
- Description caption: "Insert into the description · Images JPG, PNG, WebP, GIF" (the editor accepts only
  `ACCEPTED_IMAGE_MIME_TYPES` from `packages/editor/src/constants/config.ts`; any other file is ignored today
  without a message, see `packages/editor/src/plugins/drop.ts`).
- Attachments caption: "Add attachments · Documents, images, audio, video, archives · max X MB per file · up to 10
  files" (decided 2026-12-20 instead of "Any file type": the API accepts only its `ATTACHMENT_MIME_TYPES`) (X from
  `useFileSize().maxFileSize`, the instance `FILE_SIZE_LIMIT`).
- Dragging a non-image over the description turns its overlay into a warning ("The description accepts images
  only"). If dropped anyway, a toast suggests dropping it on Attachments. No automatic redirect.
- The overlays disappear on drop, dragleave out of the panel, or Esc.

## B. Several files per drop (attachments)

- Up to **10 files per drop**, uploaded **one after another** (the store's shared progress debounce makes parallel
  progress bars stutter), each with its own progress row (the store already tracks uploads by temp id).
- Files over the size limit are skipped, the rest still upload; one summary toast for the skipped ones
  ("2 files skipped: larger than 5 MB"). More than 10: the first 10 upload, a toast says the rest were skipped.
- The paperclip button in the work item toolbar (`issue-detail-widgets/attachments/quick-action-button.tsx`)
  also accepts several files.
- The activity list is refreshed once after the batch.

## B2. Text files upload (added 2026-12-20)

Upstream v1.5.1 names an upload's type from its first bytes only (`packages/services/src/file/helper.ts`), so a
TXT, CSV, MD, JSON or SQL file got an empty type and the API refused it: text files could not be attached at all.
A file without a signature now gets its type from a short list of text types (the browser's type, else the
extension). Since `lb.9` upstream does this for TXT, CSV, JSON and MD, and checks that the content is text; the fork
only adds LOG, XML and SQL to its list. The API still checks its allowlist. It applies to
every upload of the web app (attachments, editor assets, covers); the server refuses text types where only images
are allowed, as before.

## C. Attachment preview (modal lightbox)

Clicking any attachment opens a modal instead of `window.open` (which downloads, because the API redirects with
`Content-Disposition: attachment`).

- Toolbar: file name, size, Download, Open in new tab, Close (also Esc). ‹ › (and arrow keys) go through all
  attachments of the work item.
- Images (JPG, PNG, GIF, WebP, BMP, SVG): `<img>` (the disposition header does not apply to `<img>`), zoom in/out
  and fit.
- PDF: `fetch` the attachment URL (same origin, follows the redirect to the bucket), make a `Blob` with type
  `application/pdf`, show the object URL in an `<iframe>` (the browser's own viewer). Revoke the URL on close.
- Video and audio: `<video>` / `<audio controls>` from a blob URL of the attachment.
- TXT, MD, CSV: plain text in a `<pre>` (no Markdown or table rendering). Size limit = the instance
  `FILE_SIZE_LIMIT`, so in practice no extra limit.
- Everything else: icon, name, size, the text "Preview isn't available for this file. Download it to view its
  contents." (ID: "Pratinjau tidak tersedia untuk file ini. Silakan unduh file untuk melihat isinya.") and a
  Download button.
- Loading and error states (fetch failed: the same message as "not available" plus the error hint).

## How

- New code lives in `apps/web/lantabura/` (fork-owned). Upstream files change as little as possible, following
  "Changing an upstream component" in `LANTABURA.md` (wrap first; copy and swap one import only if wrapping
  cannot do it; never comment out upstream code). Every upstream edit carries a `lantabura:` marker and an entry
  in `lantabura/upstream-touchpoints.yml` in the same commit.
- New UI strings: namespace `lantabura` in `packages/i18n/src/locales/<lang>/common.json`, sub-objects
  `drop_zone` (A, B) and `attachment_preview` (C). `en` and `id` (register "kamu", glossary `lantabura/R-ID.md`)
  first; every other locale after, with the `translate` skill.

## Tests and release

- Unit tests (vitest, `apps/web/lantabura/**/*.test.ts`): file classification, captions, the batch rules.
- Playwright acceptance against the local stack (`lantabura/acceptance/`): drag overlay, multi-file drop,
  preview of an image, a PDF, a text file and an unsupported file; Chromium and Firefox.
- Synthetic `dispatchEvent` drags are not enough: they run every listener in one task, so the page cannot
  re-render during the drop. The owner's manual test (a real drag from Folio on Hyprland, 2026-12-20) found two
  bugs they missed: the drag state reset at the start of the drop removed the attachments stand-in zone before
  its handler ran, and a capture-phase `preventDefault` on the description made ProseMirror ignore the drop.
  `r6-drop.mjs` section R now drops through CDP `Input.dispatchDragEvent` (Chromium), which runs like a real drop.
- Second manual test (2026-12-20), owner's decisions: an image dropped anywhere in the description zone goes on
  its own line, under the line under the pointer, or at the end when the pointer is below the text (upstream
  split the line at the exact point, and dropped nothing outside the text). Several images go one under the
  other. The "N% done" row of an upload must not stay once the upload ended (upstream bug, fixed in
  `attachment.store.ts`); the success toast of the batch upload reports the result.
- `bun run lantabura/checks/{touchpoints,grants,topics,locales}.ts`, `pnpm check`, `pnpm --filter=@plane/i18n
sync:check` pass.
- Release `lb.6` per `lantabura/deploy/RUNBOOK.md`; every push and every server step waits for the owner's OK.

## Deferred

A draggable/resizable floating window, pdf.js, previews of Office files, the same overlays in Pages and comments.
