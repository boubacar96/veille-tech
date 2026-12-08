import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { sortAlerts } from "../lib/logic";
import type { Entry } from "../lib/types";
import { useStore } from "../state/store";
import { space, type, useTheme } from "../theme";
import { Button, Card, IconButton, Muted, Row } from "./ui";

export function openAlert(link: string) {
  router.push({ pathname: "/alert", params: { link } });
}

/** The orange card at the top of « Aujourd'hui »: one alert at a time, treated ones last. */
export function AlertCard({ alerts }: { alerts: Entry[] }) {
  const theme = useTheme();
  const { marks, mark } = useStore();
  const treated = new Set(marks.treated);
  const sorted = sortAlerts(alerts, treated);
  const [index, setIndex] = useState(0);
  const waiting = alerts.filter((a) => !treated.has(a.link)).length;

  if (alerts.length === 0) {
    return (
      <Card tone="calm">
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Rien d'urgent</Text>
        <Muted>Aucune alerte de sécurité dans tes sources pour ce jour.</Muted>
      </Card>
    );
  }
  const current = sorted[Math.min(index, sorted.length - 1)];
  const done = treated.has(current.link);
  return (
    <Card tone="alert" style={done ? { opacity: 0.65 } : undefined}>
      <Row>
        <Text style={[styles.badge, { color: theme.onAccent, backgroundColor: done ? theme.muted : theme.alert }]}>
          {done ? "Traitée" : String(current.severity ?? "Alerte")}
        </Text>
        <Muted style={{ flex: 1 }}>{waiting === 0 ? "Toutes traitées" : waiting === 1 ? "1 à traiter" : `${waiting} à traiter`}</Muted>
        {sorted.length > 1 && (
          <>
            <IconButton icon="chevron-left" label="Alerte précédente" onPress={() => setIndex((i) => Math.max(0, i - 1))} />
            <Text style={{ color: theme.text, fontSize: type.small }}>{`${Math.min(index, sorted.length - 1) + 1} / ${sorted.length}`}</Text>
            <IconButton icon="chevron-right" label="Alerte suivante"
              onPress={() => setIndex((i) => Math.min(sorted.length - 1, i + 1))} />
          </>
        )}
      </Row>
      <Text style={[styles.title, { color: theme.text }]}>{current.title || current.link}</Text>
      {!!current.action && (
        <View style={[styles.todo, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.todoLabel, { color: theme.alert }]}>Quoi faire</Text>
          <Text style={{ color: theme.text, fontSize: type.body, lineHeight: 21 }}>{String(current.action)}</Text>
        </View>
      )}
      <Row wrap>
        <Button label="Voir la fiche" icon="file-text" kind="alert" onPress={() => openAlert(current.link)} />
        <Button label={done ? "Marquer non traitée" : "Marquer traitée"} icon={done ? "rotate-ccw" : "check"}
          onPress={() => mark({ kind: "treated", link: current.link, on: !done })} />
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  badge: { fontSize: type.small, fontWeight: "700", paddingHorizontal: space.s, paddingVertical: 3, borderRadius: 6,
    overflow: "hidden" },
  title: { fontSize: type.title + 2, fontWeight: "700", lineHeight: 25 },
  todo: { borderWidth: 1, borderRadius: 10, padding: space.m, gap: space.xs },
  todoLabel: { fontSize: type.small, fontWeight: "700" },
});
