import { Pressable, StyleSheet, Text, View } from "react-native";

import { shortDay } from "../format";
import type { Entry } from "../lib/types";
import { openLink, shareLink } from "../links";
import { useStore } from "../state/store";
import { space, type, useTheme } from "../theme";
import { useToast } from "./Toast";
import { Card, IconButton, Row } from "./ui";

/** Strips what the server stores alongside an entry before keeping a copy as a favourite. */
export function entryCopy(entry: Entry): Entry {
  const { title, link, summary, source, category, published, action, severity, cves, products, day } = entry;
  return Object.fromEntries(Object.entries({ title, link, summary, source, category, published, action, severity,
    cves, products, day }).filter(([, v]) => v !== undefined)) as Entry;
}

export function useEntryActions(entry: Entry) {
  const { marks, mark } = useStore();
  const toast = useToast();
  const saved = marks.saved.some((s) => s.link === entry.link);
  const read = marks.read.includes(entry.link);
  return {
    saved,
    read,
    open: () => {
      if (!read) void mark({ kind: "read", link: entry.link, on: true });
      void openLink(entry.link);
    },
    toggleSave: () => {
      void mark({ kind: "saved", link: entry.link, on: !saved, ...(saved ? {} : { entry: entryCopy(entry) }) });
      toast(saved ? "Retiré de « À lire »" : "Gardé dans « À lire »");
    },
    share: async () => {
      const result = await shareLink(entry.title ?? "Article", entry.link);
      if (result === "copied") toast("Lien copié");
    },
  };
}

export function EntryCard({ entry, day }: { entry: Entry; day?: string }) {
  const theme = useTheme();
  const { saved, read, open, toggleSave, share } = useEntryActions(entry);
  const meta = [entry.source, day ? shortDay(day) : null].filter(Boolean).join(", ");
  return (
    <Card style={styles.card}>
      <Pressable accessibilityRole="link" accessibilityHint="Ouvre l'article dans le navigateur" onPress={open}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, gap: space.xs })}>
        <Row style={{ alignItems: "flex-start" }}>
          {!read && <View accessibilityLabel="Non lu" style={[styles.dot, { backgroundColor: theme.calm }]} />}
          <Text style={[styles.title, { color: read ? theme.muted : theme.text }]}>{entry.title || entry.link}</Text>
        </Row>
        {!!entry.summary && <Text numberOfLines={4} style={[styles.summary, { color: theme.muted }]}>{entry.summary}</Text>}
      </Pressable>
      <Row>
        <Text numberOfLines={1} style={[styles.meta, { color: theme.muted }]}>{meta}</Text>
        <IconButton icon="bookmark" label={saved ? "Retirer de À lire" : "Garder pour plus tard"} active={saved}
          onPress={toggleSave} />
        <IconButton icon="share-2" label="Partager" onPress={share} />
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.s, paddingBottom: space.xs },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  title: { flex: 1, fontSize: type.title, fontWeight: "600", lineHeight: 23 },
  summary: { fontSize: type.body, lineHeight: 21 },
  meta: { flex: 1, fontSize: type.small },
});
