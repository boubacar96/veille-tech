// Screen « À lire » : articles kept on this phone, newest first.
import { $, app, entryCard } from "./ui.js";

export function renderSaved() {
  const kept = [...app.saved.values()].sort((a, b) => b.savedAt - a.savedAt);
  $("saved-empty").hidden = kept.length > 0;
  $("saved-list").replaceChildren(
    ...kept.map((entry) => entryCard(entry, { removeLabel: "Retirer", onSavedChange: renderSaved })));
}
