import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { useEntryActions } from "../components/EntryCard";
import { Button, Card, Chip, Heading, IconButton, Muted, Row } from "../components/ui";
import { dayLabel } from "../format";
import type { Entry } from "../lib/types";
import { nvdLink, openLink } from "../links";
import { useStore } from "../state/store";
import { space, type, useTheme } from "../theme";

function findAlert(days: string[], digests: Record<string, { alerts?: Entry[] }>, link: string) {
  for (const day of days) {
    const found = digests[day]?.alerts?.find((a) => a.link === link);
    if (found) return { alert: found, day };
  }
  return null;
}

function Sheet({ alert, day }: { alert: Entry; day: string }) {
  const theme = useTheme();
  const { marks, mark } = useStore();
  const { saved, read, toggleSave, share } = useEntryActions(alert);
  const treated = marks.treated.includes(alert.link);
  const marked = useRef(false);
  useEffect(() => {
    if (!read && !marked.current) {
      marked.current = true;
      void mark({ kind: "read", link: alert.link, on: true }); // opening the sheet reads the alert
    }
  }, [read, alert.link, mark]);
  const cves = Array.isArray(alert.cves) ? alert.cves.filter((c): c is string => typeof c === "string") : [];
  const products = Array.isArray(alert.products) ? alert.products.filter((p): p is string => typeof p === "string" && !!p) : [];
  return (
    <>
      <Row>
        <Text style={[styles.badge, { backgroundColor: treated ? theme.muted : theme.alert, color: theme.onAccent }]}>
          {treated ? "Traitée" : String(alert.severity ?? "Alerte")}
        </Text>
      </Row>
      <Heading level={1}>{alert.title || alert.link}</Heading>
      <Muted>{[alert.source, dayLabel(day)].filter(Boolean).join(", ")}</Muted>
      {!!alert.summary && <Text style={[styles.body, { color: theme.text }]}>{alert.summary}</Text>}
      {!!alert.action && (
        <Card tone="calm">
          <Text style={[styles.label, { color: theme.calm }]}>Quoi faire</Text>
          <Text style={[styles.body, { color: theme.text }]}>{String(alert.action)}</Text>
        </Card>
      )}
      {products.length > 0 && (
        <View style={{ gap: space.s }}>
          <Text style={[styles.label, { color: theme.muted }]}>Produits concernés</Text>
          <Row wrap>{products.map((p) => <Chip key={p} label={p} />)}</Row>
        </View>
      )}
      {cves.length > 0 && (
        <View style={{ gap: space.s }}>
          <Text style={[styles.label, { color: theme.muted }]}>Vulnérabilités</Text>
          <Row wrap>
            {cves.map((cve) => (
              <Button key={cve} label={cve} icon="external-link" compact accessibilityLabel={`${cve} sur le site du NVD`}
                onPress={() => openLink(nvdLink(cve))} />
            ))}
          </Row>
        </View>
      )}
      <Row wrap>
        <Button label="Lire l'avis d'origine" icon="external-link" kind="alert" onPress={() => openLink(alert.link)} />
        <Button label={treated ? "Marquer comme non traitée" : "Marquer comme traitée"} icon={treated ? "rotate-ccw" : "check"}
          kind={treated ? "quiet" : "primary"} onPress={() => mark({ kind: "treated", link: alert.link, on: !treated })} />
      </Row>
      <Row wrap>
        <Button label={saved ? "Gardée" : "Garder"} icon="bookmark" onPress={toggleSave} />
        <Button label="Partager" icon="share-2" onPress={share} />
      </Row>
    </>
  );
}

/** Full-screen sheet of one alert: /alert?link=… (also opened from a notification). */
export default function AlertScreen() {
  const theme = useTheme();
  const { link } = useLocalSearchParams<{ link?: string }>();
  const { days, digests, loading, refresh } = useStore();
  const found = typeof link === "string" ? findAlert(days, digests, link) : null;
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));
  return (
    <ScrollView style={{ backgroundColor: theme.bg }} contentContainerStyle={styles.page}>
      <Row>
        <IconButton icon="arrow-left" label="Retour" onPress={back} color={theme.text} />
        <Muted>Fiche d'alerte</Muted>
      </Row>
      {found ? <Sheet alert={found.alert} day={found.day} /> : (
        <Card>
          <Text style={{ color: theme.text, fontSize: type.body }}>
            {loading ? "Chargement de l'alerte…" : "Cette alerte n'est plus dans les 7 derniers jours."}
          </Text>
          {!loading && <Button label="Actualiser" icon="refresh-cw" onPress={refresh} />}
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.l, gap: space.l, width: "100%", maxWidth: 760, alignSelf: "center", paddingBottom: space.xl * 2 },
  badge: { fontSize: type.small, fontWeight: "700", paddingHorizontal: space.s, paddingVertical: 3, borderRadius: 6, overflow: "hidden" },
  body: { fontSize: type.body + 1, lineHeight: 23 },
  label: { fontSize: type.small, fontWeight: "700" },
});
