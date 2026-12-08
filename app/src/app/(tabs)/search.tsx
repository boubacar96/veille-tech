import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, TextInput, View } from "react-native";

import { EntryCard } from "../../components/EntryCard";
import { Card, Chip, Chips, Heading, Message, Muted, Screen } from "../../components/ui";
import { plural } from "../../format";
import { Offline } from "../../lib/api";
import type { SearchResult } from "../../lib/types";
import { useSession } from "../../state/session";
import { useStore } from "../../state/store";
import { radius, space, TOUCH, type, useTheme } from "../../theme";

export default function Search() {
  const theme = useTheme();
  const { api } = useSession();
  const { settings, handle } = useStore();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  useEffect(() => {
    if (!api || (!query.trim() && !category)) {
      setResult(null);
      setError(null);
      return;
    }
    const ticket = ++asked.current;
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const found = await api.search(query.trim(), category);
        if (ticket === asked.current) { setResult(found); setError(null); }
      } catch (e) {
        if (ticket !== asked.current) return;
        if (!handle(e)) setError(e instanceof Error ? e.message : "Recherche impossible.");
        if (e instanceof Offline) setError("La recherche demande une connexion.");
      } finally {
        if (ticket === asked.current) setBusy(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [api, query, category, handle]);

  const categories = settings?.settings.categories ?? [];
  return (
    <Screen maxWidth={860}>
      <Heading level={1}>Rechercher</Heading>
      <TextInput value={query} onChangeText={setQuery} placeholder="Cherche dans les 30 derniers jours"
        placeholderTextColor={theme.muted} accessibilityLabel="Rechercher dans les articles" autoCorrect={false}
        returnKeyType="search" clearButtonMode="while-editing"
        style={{ minHeight: TOUCH + 4, borderRadius: radius.l, borderWidth: 1, borderColor: theme.border,
          backgroundColor: theme.card, color: theme.text, fontSize: type.title, paddingHorizontal: space.l }} />
      <Chips>
        <Chip label="Toutes les rubriques" selected={!category} onPress={() => setCategory("")} />
        {categories.map((c) => (
          <Chip key={c.id} label={c.emoji ? `${c.emoji} ${c.name}` : c.name} selected={category === c.id}
            onPress={() => setCategory(category === c.id ? "" : c.id)} />
        ))}
      </Chips>
      <Message text={error} tone="alert" />
      {busy && <ActivityIndicator color={theme.calm} accessibilityLabel="Recherche en cours" />}
      {!result && !error && (
        <Card><Muted>Les mots sont cherchés dans le titre, le résumé et la source, sans tenir compte des accents.</Muted></Card>
      )}
      {result && (
        <View style={{ gap: space.m }}>
          <Muted>
            {result.total === 0 ? "Aucun résultat."
              : result.total > result.entries.length
                ? `${plural(result.total, "résultat", "résultats")}, les ${result.entries.length} plus récents affichés.`
                : plural(result.total, "résultat", "résultats")}
          </Muted>
          {result.entries.map((entry) => (
            <EntryCard key={`${entry.day}-${entry.link}`} entry={entry} day={typeof entry.day === "string" ? entry.day : undefined} />
          ))}
        </View>
      )}
    </Screen>
  );
}
