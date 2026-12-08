// Screen « Rechercher » : every article of the last 30 days, searched on the phone.
import { categoryLabel, matches } from "./logic.js";
import { $, app, el, entryCard, getJSON } from "./ui.js";

const SHOWN = 60;
let archive = null;
let missing = 0;

async function loadArchive() {
  const days = app.index.archive ?? [];
  const loaded = await Promise.allSettled(days.map((day) => getJSON(`data/archive/${day}.json`)));
  archive = [];
  missing = 0;
  loaded.forEach((result, i) => {
    if (result.status === "fulfilled" && Array.isArray(result.value)) {
      for (const entry of result.value) archive.push({ ...entry, day: days[i] });
    } else {
      missing += 1;
    }
  });
}

function fillCategories() {
  const select = $("search-category");
  const chosen = select.value;
  select.replaceChildren(el("option", { value: "", textContent: "Toutes les rubriques" }),
    ...app.settings.categories.map((category) => el("option", {
      value: category.id, textContent: categoryLabel(app.settings.categories, category.id),
    })));
  select.value = [...select.options].some((option) => option.value === chosen) ? chosen : "";
}

function render() {
  if (!archive) return;
  const found = archive.filter((entry) => matches(entry, $("search-input").value, $("search-category").value));
  let count = found.length === 0 ? "Aucun article ne correspond."
    : found.length === 1 ? "1 article" : `${found.length} articles`;
  if (archive.length === 0) count = "L'historique est vide : il se remplit à chaque vérification.";
  if (found.length > SHOWN) count += `, les ${SHOWN} plus récents affichés. Précise ta recherche pour voir les autres.`;
  if (missing > 0) count += ` ${missing} jour${missing > 1 ? "s" : ""} de l'historique n'a pas pu être chargé : reconnecte-toi.`;
  $("search-count").textContent = count;
  $("search-results").replaceChildren(...found.slice(0, SHOWN).map((entry) => entryCard(entry)));
}

export async function openSearch() {
  fillCategories();
  if (!archive || missing > 0) {
    $("search-count").textContent = "Chargement de l'historique…";
    await loadArchive();
  }
  render();
}

export function setupSearch() {
  $("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    $("search-input").blur(); // closes the phone keyboard
  });
  $("search-input").addEventListener("input", render);
  $("search-category").addEventListener("change", render);
}
