# UI/UX feedback, round 2 (planned for `lb.7`)

Status: **requirements proposed on 2026-12-23, not built yet**. The open decisions at the end wait for the owner.
Work branch `lantabura/ui-ux-feedback`. Round 1: `FEEDBACK-1.md`.

## Request

The owner, 2026-12-23: bring the drag and drop UI/UX of round 1 to the comment box.

## Today (read in the code, not yet reproduced in a browser)

- The comment editor (`LiteTextEditor`) already takes dropped images through the same upstream handler as the
  description (`packages/editor/src/plugins/drop.ts`). It has the problems round 1 fixed there: no overlay, an
  image splits the line under the pointer, a drop outside the text is not inserted, other files get no message.
- A file dragged over the work item lights up the description and the attachments, not the comment box.
- The API accepts only JPEG, PNG, WebP and GIF as comment assets (`apps/api/plane/app/views/asset/v2.py`). There is
  no attachment that belongs to a comment.
- **Sending too early.** The editor keeps one `uploadInProgress` flag for all images. With several images the first
  one to finish clears it, so Comment and Enter work again while others still upload, and the comment is saved
  with images that have no source. The description saves again after each upload; a comment is sent once.

## Where it applies

Both comment editors, on the full work item page and in the peek view:

- the new comment box (`components/comments/comment-create.tsx`), on the All and Comments tabs;
- the edit form of an existing comment (`components/comments/card/edit-form.tsx`), while it is open.

Intake renders the same components, so it gets them too. A comment that is only shown, and an archived work item,
is not a target.

## A. Overlay

- The whole comment box is the target, toolbar and button included. Its overlay shows together with the other two,
  with the same look, emphasis under the pointer, and removal on drop, leave and Esc.
- Caption: "Insert into the comment · Images JPG, PNG, WebP, GIF". The composer is low: the text must fit without
  the page jumping when a drag starts.
- Other files: "Comments accept images only"; a mix: "Only the images will be inserted into the comment".

## B. Drop

- Images go on their own line under the line under the pointer, or at the end; several go one under the other.
- In an empty comment the image comes first, without a blank line above it.
- Up to 10 images per drop. Too large or too many: skipped with the round 1 toasts, not the editor's English
  `alert()`; the rest is inserted.
- Other files are not inserted; a toast says so and points to Attachments (open decision 1).
- Text already typed stays, and nothing is sent by the drop itself.

## C. Sending waits for every image

- Comment, Save and Enter stay blocked until all uploads of that comment have ended.
- A failed upload does not block forever: a toast says how many images failed, and they are not sent as broken images.
- Holds for images from a drop, a paste and the toolbar button.

## How

- Wrap both components in `apps/web/lantabura/drop-zone/` and point one import at each wrapper
  (`issue-activity/root.tsx`, `comments/card/display.tsx`), with markers and `upstream-touchpoints.yml` entries.
- Reuse `drag-state.ts`, `drop-overlay.tsx`, `files.ts` and `editor-drop.ts`; share the drop handling with
  `description-input.tsx` instead of copying it.
- C: count the uploads in a wrapped `activityOperations.uploadCommentAsset`. If blocking the submit from the wrapper
  is not reliable, use a small marked edit of the two upstream submit conditions.
- No backend change. New strings in `lantabura.drop_zone` for every locale (`translate` skill).

## Tests

- Unit: insert position in an empty document, the limits for images, the upload counter (parallel, failed).
- `lantabura/acceptance/r7-comment-drop.mjs`, added to `run.sh`; page and peek, new comment and edit: overlays,
  wrong file type, two images on their own lines, blocked submit with one slow upload, one failed upload, and the
  images still there after a reload. On Chromium also real drags through CDP, as in `r6-drop.mjs` section R.
- `r6-drop.mjs` and `r6-preview.mjs` keep passing; the full acceptance runs on both browsers.

## Open decisions

1. **Files that are not images, dropped on a comment.** (a) Recommended: a toast points to Attachments, as in the
   description. (b) Upload them to the work item's attachments and put a link in the comment.
2. **Intake description.** Round 1 did not cover it, so in Intake the comment box would have the overlay and the
   description would not. Recommended: include it; it is one import swap.
