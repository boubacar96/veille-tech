import { View } from "react-native";

import { EntryCard } from "../../components/EntryCard";
import { Card, Heading, Muted, Screen } from "../../components/ui";
import { plural } from "../../format";
import { useStore } from "../../state/store";
import { space } from "../../theme";

export default function Saved() {
  const { marks } = useStore();
  const saved = [...marks.saved].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <Screen maxWidth={860}>
      <Heading level={1}>À lire</Heading>
      {saved.length === 0 ? (
        <Card>
          <Muted>Garde un article avec l'icône marque-page : il t'attendra ici, sur le téléphone comme sur le site.</Muted>
        </Card>
      ) : (
        <View style={{ gap: space.m }}>
          <Muted>{plural(saved.length, "article gardé", "articles gardés")}</Muted>
          {saved.map((s) => <EntryCard key={s.link} entry={s.entry ?? { link: s.link }} />)}
        </View>
      )}
    </Screen>
  );
}
