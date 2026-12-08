import { useMemo, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { AlertCard } from "../../components/AlertCard";
import { EntryCard } from "../../components/EntryCard";
import { Button, Card, Chip, Chips, Heading, Muted, Row, useWide } from "../../components/ui";
import { dayLabel, hourOf, plural, shortDay } from "../../format";
import { digestEntries, groupSections, olderUnreadAlerts, unreadCount } from "../../lib/logic";
import { openLink } from "../../links";
import { useStore } from "../../state/store";
import { radius, space, type, useTheme } from "../../theme";

function Stat({ value, label, tone }: { value: string; label: string; tone?: string }) {
  const theme = useTheme();
  return (
    <View accessible accessibilityLabel={`${label} : ${value}`}
      style={[styles.stat, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.statValue, { color: tone ?? theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.muted }]}>{label}</Text>
    </View>
  );
}

export default function Today() {
  const theme = useTheme();
  const { wide, columns } = useWide();
  const { days, digests, marks, settings, state, loading, refresh, mark } = useStore();
  const [chosen, setChosen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const day = chosen && days.includes(chosen) ? chosen : days[0];
  const digest = day ? digests[day] : undefined;
  const read = useMemo(() => new Set(marks.read), [marks.read]);
  const categories = settings?.settings.categories ?? [];
  const sources = settings?.settings.sources ?? [];
  const followed = new Set(categories.filter((c) => c.followed).map((c) => c.id));
  const active = sources.filter((s) => followed.has(s.category) || s.kind !== "news").length;
  const allDigests = days.map((d) => digests[d]);
  const unread = unreadCount(allDigests, read);
  const older = day === days[0] ? olderUnreadAlerts(allDigests, read) : 0;
  const lastRun = state?.last_run;
  const groups = groupSections(categories, digest?.sections).filter((g) => !filter || g.id === filter);
  const dayUnread = digestEntries(digest).filter((e) => !read.has(e.link));
  const name = state?.profile.first_name;

  const header = (
    <View style={{ gap: space.xs }}>
      <Heading level={1}>{name ? `Bonjour ${name}` : "Bonjour"}</Heading>
      <Muted>{day ? (day === days[0] ? dayLabel(day) : `Résumé du ${dayLabel(day)}`) : "Aucun résumé pour l'instant"}</Muted>
    </View>
  );

  if (!digest) {
    return (
      <ScrollView contentContainerStyle={styles.page} style={{ backgroundColor: theme.bg }}>
        {header}
        <Card>
          {loading ? <ActivityIndicator color={theme.calm} accessibilityLabel="Chargement" /> : (
            <>
              <Text style={{ color: theme.text, fontSize: type.body }}>
                Le premier résumé arrive après la prochaine vérification (toutes les 2 heures, de 7 h à 21 h).
              </Text>
              <Button label="Actualiser" icon="refresh-cw" onPress={refresh} />
            </>
          )}
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ backgroundColor: theme.bg }}
      contentContainerStyle={[styles.page, { paddingBottom: wide ? space.xl : 112 }]}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={theme.calm} />}>
      {header}

      {days.length > 1 && (
        <Chips>
          {days.map((d, i) => (
            <Chip key={d} label={i === 0 ? "Aujourd'hui" : shortDay(d)} selected={d === day} onPress={() => setChosen(d)} />
          ))}
        </Chips>
      )}

      {older > 0 && (
        <Card tone="alert">
          <Text style={{ color: theme.text, fontSize: type.body }}>
            {plural(older, "alerte non lue", "alertes non lues")} des jours précédents.
          </Text>
          <Button label="Voir la veille" kind="alert" compact onPress={() => setChosen(days[1])} />
        </Card>
      )}

      <AlertCard key={day} alerts={digest.alerts ?? []} />

      <Row>
        <Stat value={String(unread)} label="non lus" />
        <Stat value={`${active} / ${sources.length}`} label="sources actives" />
        <Stat value={hourOf(lastRun?.at)} label={lastRun && !lastRun.ok ? "échec du passage" : "dernière vérif."}
          tone={lastRun && !lastRun.ok ? theme.danger : undefined} />
      </Row>

      {(digest.failed_sources?.length ?? 0) > 0 && (
        <Muted>{`Sources en panne : ${digest.failed_sources?.join(", ")}.`}</Muted>
      )}
      {(digest.warnings ?? []).map((w) => <Muted key={w}>{w}</Muted>)}
      {digest.ai === false && <Muted>Le résumé automatique n'a pas pu être rédigé : les titres d'origine sont affichés.</Muted>}

      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}>
          <Chips>
            <Chip label="Tout" selected={!filter} onPress={() => setFilter("")} />
            {groups.length > 0 && groupSections(categories, digest.sections).map((g) => (
              <Chip key={g.id || "autres"} label={g.label} selected={filter === g.id && !!filter}
                onPress={() => setFilter(g.id)} />
            ))}
          </Chips>
        </View>
      </Row>
      {dayUnread.length > 0 && (
        <Row>
          <Button label="Tout marquer lu" icon="check-circle" compact onPress={() => {
            for (const entry of dayUnread) void mark({ kind: "read", link: entry.link, on: true });
          }} />
        </Row>
      )}

      <View style={[styles.columns, { flexDirection: columns > 1 ? "row" : "column" }]}>
        {Array.from({ length: columns }, (_, col) => (
          <View key={col} style={styles.column}>
            {groups.filter((_, i) => i % columns === col).map((group) => (
              <View key={group.id || "autres"} style={{ gap: space.m }}>
                <Heading level={3}>{group.label}</Heading>
                {group.entries.length === 0
                  ? <Muted>Rien de neuf dans cette rubrique.</Muted>
                  : group.entries.map((entry) => <EntryCard key={entry.link} entry={{ ...entry, category: group.id }} />)}
              </View>
            ))}
          </View>
        ))}
      </View>

      {digest.tip?.text && (
        <Card tone="calm">
          <Text style={[styles.tipLabel, { color: theme.calm }]}>Conseil du jour</Text>
          <Text style={{ color: theme.text, fontSize: type.body, lineHeight: 21 }}>{String(digest.tip.text)}</Text>
          {typeof digest.tip.source_url === "string" && (
            <Button label={String(digest.tip.source_name ?? "Source")} icon="external-link" compact
              onPress={() => openLink(digest.tip?.source_url)} />
          )}
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.l, gap: space.l, width: "100%", maxWidth: 1180, alignSelf: "center" },
  stat: { flex: 1, borderWidth: 1, borderRadius: radius.m, padding: space.m, gap: 2 },
  statValue: { fontSize: type.title + 3, fontWeight: "800" },
  statLabel: { fontSize: type.small },
  columns: { gap: space.l, alignItems: "flex-start" },
  column: { flex: 1, gap: space.xl, width: "100%" },
  tipLabel: { fontSize: type.small, fontWeight: "700" },
});
