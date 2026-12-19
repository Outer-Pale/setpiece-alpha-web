// Words for share and remove access (design/flow-share.md, "Words"), copied
// word for word; test/messages.test.ts keeps the two equal. Flow words win
// inside this flow's dialogs (T4 review, decision 3).
export const shareWords = {
  "share.heading": "Share this example",
  "share.field": "Person id",
  "share.hint.copy": "Ask your colleague to open Profile, copy their person id and send it to you.",
  "share.hint.check": "We can't check that an id belongs to a colleague. Check it before you share.",
  "share.invalid": "This is not a person id. It looks like 1b4e28ba-2fa1-11d2-883f-0016d3cca427.",
  "share.submit": "Share",
  "share.retry": "Retry",
  "share.cancel": "Cancel",
  "share.done": "Shared with {id}. They can open it now.",
  "unshare.heading": "Remove someone's access",
  "unshare.body": "Paste the person id you shared with.",
  "unshare.submit": "Remove access",
  "unshare.retry": "Retry",
  "unshare.done": "{id} no longer has access.",
  "unshare.failed": "Access not removed. Nothing was changed.",
  "viewer.label": "Viewer",
} as const;
