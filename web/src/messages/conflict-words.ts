// Words for the edit-conflict flow (design/flow-conflict.md, "Words"), copied
// word for word; test/messages.test.ts keeps the two equal.
export const conflictWords = {
  "conflict.heading": "This example changed",
  "conflict.body.rename": "It changed after you started. It is now called \"{name}\", version {version}.",
  "conflict.body.delete": "It is now called \"{name}\", version {version}. Delete it anyway?",
  "conflict.body.share": "It changed after you opened this. Share it with {id} anyway?",
  "conflict.body.unshare": "It changed after you opened this. Remove {id}'s access anyway?",
  "conflict.yourChange": "Your change",
  "conflict.apply": "Apply my change",
  "conflict.discard": "Discard my change",
  "conflict.deleteAnyway": "Delete anyway",
  "conflict.keep": "Keep it",
  "conflict.shareAnyway": "Share anyway",
  "conflict.removeAnyway": "Remove anyway",
  "conflict.cancel": "Cancel",
  "deleted.heading": "This example was deleted",
  "deleted.body": "It was deleted while you were working on it.",
  "deleted.yourText": "Your text",
  "deleted.back": "Back to examples",
} as const;
