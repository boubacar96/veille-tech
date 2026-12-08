import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { confirm, logoutWithCheck } from "../../components/confirm";
import { useToast } from "../../components/Toast";
import { Button, Card, Chip, Field, Heading, IconButton, Message, Muted, Row, Screen, useWide } from "../../components/ui";
import { plural, whenOf } from "../../format";
import { Invalid, Offline, Stale, TooMany } from "../../lib/api";
import { addCategory, addSource, moveCategory, removeCategory, removeSource, setFirstName, setNotifications,
  updateCategory } from "../../lib/settings";
import type { Category, Settings } from "../../lib/types";
import { enableNotifications } from "../../notifications";
import { useSession } from "../../state/session";
import { useStore } from "../../state/store";
import { radius, space, TOUCH, type, useTheme } from "../../theme";

const PROBE: Record<string, { text: string; accept: boolean }> = {
  valid: { text: "Flux valide.", accept: true },
  "not-a-feed": { text: "Ce n'est pas un flux RSS : vérifie l'adresse.", accept: false },
  unreachable: { text: "Illisible pour l'instant : sera vérifié au prochain passage.", accept: true },
  blocked: { text: "Adresse interne refusée : seules les adresses publiques sont lues.", accept: false },
};

function useDraft() {
  const { settings } = useStore();
  const [draft, setDraft] = useState<Settings | null>(settings?.settings ?? null);
  const [base, setBase] = useState(settings?.version ?? -1);
  useEffect(() => {
    // the server's settings changed (refresh, save): start again from them
    if (settings && settings.version !== base) {
      setDraft(settings.settings);
      setBase(settings.version);
    }
  }, [settings, base]);
  const dirty = !!settings && !!draft && JSON.stringify(draft) !== JSON.stringify(settings.settings);
  return { draft, setDraft, dirty, version: settings?.version ?? 0, reset: () => settings && setDraft(settings.settings) };
}

/** Runs an edit from lib/settings.ts; its French error goes under the section. */
function useEdit(setDraft: (s: Settings) => void, draft: Settings | null) {
  const [error, setError] = useState<string | null>(null);
  return {
    error,
    apply: (change: (s: Settings) => Settings) => {
      if (!draft) return false;
      try {
        setDraft(change(draft));
        setError(null);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Modification refusée.");
        return false;
      }
    },
  };
}

function Hours({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const theme = useTheme();
  return (
    <Row>
      <Text style={{ color: theme.muted, fontSize: type.small, width: 40 }}>{label}</Text>
      <IconButton icon="minus" label={`${label} : une heure plus tôt`} onPress={() => onChange(Math.max(7, value - 1))} />
      <Text accessibilityLabel={`${label} ${value} heures`} style={{ color: theme.text, fontSize: type.title, minWidth: 48, textAlign: "center" }}>{`${value} h`}</Text>
      <IconButton icon="plus" label={`${label} : une heure plus tard`} onPress={() => onChange(Math.min(21, value + 1))} />
    </Row>
  );
}

function CategoryRow({ category, count, draft, apply }:
  { category: Category; count: number; draft: Settings; apply: (c: (s: Settings) => Settings) => boolean }) {
  const theme = useTheme();
  const [moving, setMoving] = useState(false);
  const [name, setName] = useState(category.name); // may be empty while typing; the draft keeps the last valid name
  const others = draft.categories.filter((c) => c.id !== category.id);
  return (
    <View style={[styles.item, { borderColor: theme.border }]}>
      <Row>
        <Switch value={category.followed} accessibilityLabel={`Suivre ${category.name}`}
          onValueChange={(on) => { apply((s) => updateCategory(s, category.id, { followed: on })); }}
          trackColor={{ true: theme.calm, false: theme.border }} />
        <View style={{ width: 64 }}>
          <Field label="Emoji" value={category.emoji} maxLength={8}
            onChangeText={(emoji) => apply((s) => updateCategory(s, category.id, { emoji }))} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Nom" value={name} maxLength={40}
            onChangeText={(next) => { setName(next); apply((s) => updateCategory(s, category.id, { name: next })); }} />
        </View>
      </Row>
      <Row>
        <IconButton icon="arrow-up" label={`Monter ${category.name}`} onPress={() => apply((s) => moveCategory(s, category.id, -1))} />
        <IconButton icon="arrow-down" label={`Descendre ${category.name}`} onPress={() => apply((s) => moveCategory(s, category.id, 1))} />
        <Muted style={{ flex: 1 }}>{plural(draft.sources.filter((x) => x.category === category.id).length, "source", "sources")}</Muted>
        {count > 1 && <IconButton icon="trash-2" label={`Supprimer ${category.name}`} color={theme.danger} onPress={() => setMoving((m) => !m)} />}
      </Row>
      {moving && (
        <View style={{ gap: space.s }}>
          <Muted>{`Supprimer « ${category.name} » : ses sources vont dans…`}</Muted>
          <Row wrap>
            {others.map((o) => (
              <Chip key={o.id} label={o.emoji ? `${o.emoji} ${o.name}` : o.name}
                onPress={() => { if (apply((s) => removeCategory(s, category.id, o.id))) setMoving(false); }} />
            ))}
          </Row>
        </View>
      )}
    </View>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const toast = useToast();
  const { columns } = useWide();
  const { api, logout, logoutAll } = useSession();
  const { state, refresh, setSettings, handle } = useStore();
  const { draft, setDraft, dirty, version, reset } = useDraft();
  const profile = useEdit(setDraft, draft);
  const cats = useEdit(setDraft, draft);
  const srcs = useEdit(setDraft, draft);
  const notif = useEdit(setDraft, draft);
  const [newCat, setNewCat] = useState({ name: "", emoji: "" });
  const [newSrc, setNewSrc] = useState({ name: "", url: "", category: "" });
  const [probing, setProbing] = useState(false);
  const [probeText, setProbeText] = useState<{ text: string; ok: boolean } | null>(null);
  const [saveError, setSaveError] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [notifText, setNotifText] = useState<{ text: string; ok: boolean } | null>(null);
  const [runText, setRunText] = useState<string | null>(null);

  if (!draft) {
    return <Screen><Heading level={1}>Réglages</Heading><Card><Muted>Chargement des réglages…</Muted></Card></Screen>;
  }
  const failed = new Set(state?.last_run?.failed ?? []);
  const lastRun = state?.last_run;

  async function save() {
    if (!api || !draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await api.putSettings(draft, version);
      setSettings(saved);
      toast("Réglages enregistrés");
    } catch (e) {
      if (e instanceof Stale) {
        await refresh();
        setSaveError(["Les réglages ont changé ailleurs : tes modifications n'ont pas été enregistrées. Refais-les, puis enregistre."]);
      } else if (e instanceof Invalid) {
        setSaveError(e.warnings.length ? e.warnings : [e.message]);
      } else if (!handle(e)) {
        setSaveError([e instanceof Error ? e.message : "Enregistrement impossible."]);
      } else if (e instanceof Offline) {
        setSaveError(["Les réglages demandent une connexion : réessaie quand le réseau revient."]);
      }
    } finally {
      setSaving(false);
    }
  }

  async function probeAndAdd() {
    if (!api || !draft) return;
    const category = newSrc.category || draft.categories[0]?.id;
    try {
      addSource(draft, newSrc.name, newSrc.url, category); // checks the form before asking the server
    } catch (e) {
      srcs.apply(() => { throw e; });
      return;
    }
    setProbing(true);
    setProbeText(null);
    try {
      const result = PROBE[await api.probe(newSrc.url.trim())] ?? PROBE.unreachable;
      setProbeText({ text: result.text, ok: result.accept });
      if (result.accept && srcs.apply((s) => addSource(s, newSrc.name, newSrc.url, category))) {
        setNewSrc({ name: "", url: "", category });
      }
    } catch (e) {
      if (!handle(e)) setProbeText({ text: e instanceof Error ? e.message : "Essai impossible.", ok: false });
      else if (e instanceof Offline) setProbeText({ text: "Ajouter une source demande une connexion.", ok: false });
    } finally {
      setProbing(false);
    }
  }

  async function runNow() {
    if (!api) return;
    try {
      await api.run();
      setRunText("Vérification lancée : le résumé se met à jour d'ici une à deux minutes.");
      setTimeout(() => void refresh(), 90_000);
    } catch (e) {
      if (e instanceof TooMany) setRunText(e.message);
      else if (!handle(e)) setRunText(e instanceof Error ? e.message : "Vérification impossible.");
    }
  }

  async function notifications() {
    if (!api) return;
    try {
      await enableNotifications(api);
      setNotifText({ text: "Notifications activées sur cet appareil.", ok: true });
    } catch (e) {
      if (!handle(e)) setNotifText({ text: e instanceof Error ? e.message : "Activation impossible.", ok: false });
    }
  }

  const n = draft.notifications;
  const sections = [
    <Card key="profil">
      <Heading>Profil</Heading>
      <Field label="Prénom (facultatif, pour « Bonjour »)" value={draft.profile.first_name} maxLength={40}
        autoComplete="given-name" onChangeText={(name) => profile.apply((s) => setFirstName(s, name))} />
      <Message text={profile.error} />
    </Card>,

    <Card key="rubriques">
      <Heading>Rubriques</Heading>
      <Muted>Les rubriques suivies apparaissent dans le résumé. Les alertes de sécurité arrivent toujours.</Muted>
      {draft.categories.map((c) => (
        <CategoryRow key={c.id} category={c} count={draft.categories.length} draft={draft} apply={cats.apply} />
      ))}
      <Row style={{ alignItems: "flex-end" }}>
        <View style={{ width: 64 }}><Field label="Emoji" value={newCat.emoji} maxLength={8}
          onChangeText={(emoji) => setNewCat((v) => ({ ...v, emoji }))} /></View>
        <View style={{ flex: 1 }}><Field label="Nouvelle rubrique" value={newCat.name} maxLength={40}
          onChangeText={(name) => setNewCat((v) => ({ ...v, name }))} /></View>
      </Row>
      <Row><Button label="Ajouter la rubrique" icon="plus" onPress={() => {
        if (cats.apply((s) => addCategory(s, newCat.name, newCat.emoji))) setNewCat({ name: "", emoji: "" });
      }} /></Row>
      <Message text={cats.error} />
    </Card>,

    <Card key="sources">
      <Heading>Sources</Heading>
      {draft.categories.map((c) => {
        const list = draft.sources.filter((s) => s.category === c.id);
        if (list.length === 0) return null;
        return (
          <View key={c.id} style={{ gap: space.xs }}>
            <Text style={{ color: theme.muted, fontSize: type.small, fontWeight: "700" }}>{c.emoji ? `${c.emoji} ${c.name}` : c.name}</Text>
            {list.map((s) => (
              <Row key={s.url} style={[styles.source, { borderColor: theme.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.text, fontSize: type.body }}>{s.name}</Text>
                  <Text numberOfLines={1} style={{ color: theme.muted, fontSize: type.small }}>{s.url}</Text>
                  {failed.has(s.name) && <Text style={{ color: theme.danger, fontSize: type.small }}>En panne au dernier passage</Text>}
                </View>
                <IconButton icon="x" label={`Supprimer la source ${s.name}`} color={theme.danger}
                  onPress={() => srcs.apply((x) => removeSource(x, s.url))} />
              </Row>
            ))}
          </View>
        );
      })}
      <Field label="Nom de la nouvelle source" value={newSrc.name} maxLength={60}
        onChangeText={(name) => setNewSrc((v) => ({ ...v, name }))} />
      <Field label="Adresse du flux RSS" value={newSrc.url} autoCapitalize="none" autoCorrect={false} keyboardType="url"
        placeholder="https://exemple.fr/feed" onChangeText={(url) => setNewSrc((v) => ({ ...v, url }))} />
      <Row wrap>
        {draft.categories.map((c) => (
          <Chip key={c.id} label={c.emoji ? `${c.emoji} ${c.name}` : c.name}
            selected={(newSrc.category || draft.categories[0]?.id) === c.id}
            onPress={() => setNewSrc((v) => ({ ...v, category: c.id }))} />
        ))}
      </Row>
      <Row><Button label={probing ? "Essai du flux…" : "Essayer et ajouter"} icon="rss" disabled={probing} onPress={probeAndAdd} /></Row>
      {probeText && <Message text={probeText.text} tone={probeText.ok ? "calm" : "danger"} />}
      <Message text={srcs.error} />
    </Card>,

    <Card key="notifications">
      <Heading>Notifications</Heading>
      <Row wrap>
        <Chip label="Alertes seulement" selected={n.mode === "alerts"} onPress={() => notif.apply((s) => setNotifications(s, { ...n, mode: "alerts" }))} />
        <Chip label="Alertes et nouveaux articles" selected={n.mode === "all"} onPress={() => notif.apply((s) => setNotifications(s, { ...n, mode: "all" }))} />
      </Row>
      <Hours label="De" value={n.start} onChange={(start) => notif.apply((s) => setNotifications(s, { ...n, start }))} />
      <Hours label="À" value={n.end} onChange={(end) => notif.apply((s) => setNotifications(s, { ...n, end }))} />
      <Muted>Le résumé du matin arrive au premier passage de la plage ; ce qui est trouvé en dehors attend le suivant.</Muted>
      <Message text={notif.error} />
      <Row><Button label="Activer sur cet appareil" icon="bell" onPress={notifications} /></Row>
      {notifText && <Message text={notifText.text} tone={notifText.ok ? "calm" : "danger"} />}
    </Card>,

    <Card key="serveur">
      <Heading>Serveur</Heading>
      {state && !state.server.persistent && (
        <Message tone="alert" text="Attention : le dossier /data n'est pas un volume persistant. Les données seront perdues au prochain déploiement (voir le guide)." />
      )}
      <Text style={{ color: theme.text, fontSize: type.body }}>
        {`Dernier passage : ${whenOf(lastRun?.at)}`}
        {lastRun ? (lastRun.ok ? `, ${plural(lastRun.new_count, "nouveauté", "nouveautés")}` : ", échec") : ""}
      </Text>
      {lastRun && lastRun.failed.length > 0 && <Muted>{`Sources en panne : ${lastRun.failed.join(", ")}.`}</Muted>}
      <Row><Button label="Vérifier maintenant" icon="refresh-cw" onPress={runNow} /></Row>
      <Message text={runText} tone="calm" />
      {state && <Muted>{`Version ${state.server.version}`}</Muted>}
    </Card>,

    <Card key="compte">
      <Heading>Compte</Heading>
      <Row wrap>
        <Button label="Se déconnecter" icon="log-out" onPress={() => logoutWithCheck(logout)} />
        <Button label="Déconnecter tous les appareils" icon="slash" kind="danger" onPress={async () => {
          if (await confirm("Déconnecter tous les appareils ?", "Le téléphone et le site devront se reconnecter avec le mot de passe.",
            "Tout déconnecter", "Annuler")) {
            try { await logoutAll(); } catch (e) { handle(e); }
          }
        }} />
      </Row>
    </Card>,
  ];

  const split = columns > 1;
  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <Screen>
        <Heading level={1}>Réglages</Heading>
        {split ? (
          <Row style={{ alignItems: "flex-start", gap: space.l }}>
            <View style={{ flex: 1, gap: space.l }}>{sections.filter((_, i) => i % 2 === 0)}</View>
            <View style={{ flex: 1, gap: space.l }}>{sections.filter((_, i) => i % 2 === 1)}</View>
          </Row>
        ) : sections}
      </Screen>
      {(dirty || saveError) && (
        <View style={[styles.saveBar, { backgroundColor: theme.card, borderColor: theme.border, bottom: split ? space.l : 88 }]}>
          <View style={{ flex: 1, gap: space.xs }}>
            {saveError ? saveError.map((w) => <Message key={w} text={w} />) : <Muted>Modifications non enregistrées</Muted>}
          </View>
          {dirty && <Button label="Annuler" onPress={() => { reset(); setSaveError(null); }} compact />}
          {dirty && <Button label={saving ? "Enregistrement…" : "Enregistrer"} kind="primary" disabled={saving} onPress={save} compact />}
          {!dirty && <Pressable accessibilityRole="button" accessibilityLabel="Fermer" onPress={() => setSaveError(null)}
            style={{ minWidth: TOUCH, minHeight: TOUCH, justifyContent: "center", alignItems: "center" }}>
            <Text style={{ color: theme.muted, fontSize: type.body }}>Fermer</Text></Pressable>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { borderTopWidth: 1, paddingTop: space.m, gap: space.s },
  source: { borderTopWidth: 1, paddingTop: space.s },
  saveBar: { position: "absolute", left: space.m, right: space.m, maxWidth: 720, alignSelf: "center", flexDirection: "row",
    alignItems: "center", gap: space.s, padding: space.m, borderRadius: radius.m, borderWidth: 1,
    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, elevation: 8 },
});
