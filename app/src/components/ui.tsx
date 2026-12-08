import Feather from "@expo/vector-icons/Feather";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type StyleProp,
  type TextInputProps, type ViewStyle } from "react-native";

import { radius, space, TOUCH, type, useTheme } from "../theme";

export type IconName = ComponentProps<typeof Feather>["name"];
export const WIDE = 900;
export const WIDER = 1280;

export function useWide() {
  const { width } = useWindowDimensions();
  return { wide: width >= WIDE, columns: width >= WIDER ? 3 : width >= WIDE ? 2 : 1 };
}

/** Scrolling page with room for the floating bar on phones. */
export function Screen({ children, maxWidth = 1180 }: { children: ReactNode; maxWidth?: number }) {
  const theme = useTheme();
  const { wide } = useWide();
  return (
    <ScrollView style={{ backgroundColor: theme.bg }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.screen, { paddingBottom: wide ? space.xl : 112, maxWidth }]}>
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, tone = "plain" }:
  { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: "plain" | "alert" | "calm" }) {
  const theme = useTheme();
  const tones = {
    plain: { backgroundColor: theme.card, borderColor: theme.border },
    alert: { backgroundColor: theme.alertSoft, borderColor: theme.alert },
    calm: { backgroundColor: theme.calmSoft, borderColor: theme.calm },
  };
  return <View style={[styles.card, tones[tone], style]}>{children}</View>;
}

export function Heading({ children, level = 2 }: { children: ReactNode; level?: 1 | 2 | 3 }) {
  const theme = useTheme();
  const size = level === 1 ? type.huge : level === 2 ? type.title + 2 : type.title;
  return <Text accessibilityRole="header" style={{ color: theme.text, fontSize: size, fontWeight: "700" }}>{children}</Text>;
}

export function Muted({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return <Text style={[{ color: theme.muted, fontSize: type.small, lineHeight: 19 }, style as never]}>{children}</Text>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  kind?: "primary" | "alert" | "quiet" | "danger";
  disabled?: boolean;
  accessibilityLabel?: string;
  compact?: boolean;
};

export function Button({ label, onPress, icon, kind = "quiet", disabled, accessibilityLabel, compact }: ButtonProps) {
  const theme = useTheme();
  const fill = { primary: theme.calm, alert: theme.alert, quiet: theme.raised, danger: theme.raised }[kind];
  const ink = { primary: theme.onAccent, alert: theme.onAccent, quiet: theme.text, danger: theme.danger }[kind];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress}
      disabled={disabled} accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.button, compact && styles.compact,
        { backgroundColor: fill, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }]}>
      {icon && <Feather name={icon} size={16} color={ink} />}
      <Text style={[styles.buttonText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, active, color }:
  { icon: IconName; label: string; onPress: () => void; active?: boolean; color?: string }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!active }}
      onPress={onPress} hitSlop={4}
      style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.6 : 1 }]}>
      <Feather name={icon} size={19} color={color ?? (active ? theme.calm : theme.muted)} />
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, tone }:
  { label: string; selected?: boolean; onPress?: () => void; tone?: string }) {
  const theme = useTheme();
  const body = (
    <Text style={[styles.chipText, { color: selected ? theme.onAccent : tone ?? theme.text }]}>{label}</Text>
  );
  const style = [styles.chip, { backgroundColor: selected ? theme.calm : theme.raised, borderColor: selected ? theme.calm : theme.border }];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!selected }} onPress={onPress}
      style={({ pressed }) => [...style, { opacity: pressed ? 0.75 : 1 }]}>
      {body}
    </Pressable>
  );
}

export function Chips({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {children}
    </ScrollView>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const theme = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: space.xs, flexGrow: 1 }}>
      <Text style={{ color: theme.muted, fontSize: type.small, fontWeight: "600" }}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={theme.muted} {...rest}
        style={[styles.input, { backgroundColor: theme.raised, color: theme.text, borderColor: theme.border }, style]} />
    </View>
  );
}

export function Row({ children, wrap, style }: { children: ReactNode; wrap?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, wrap && { flexWrap: "wrap" }, style]}>{children}</View>;
}

export function Message({ text, tone = "danger" }: { text: string | null | undefined; tone?: "danger" | "calm" | "alert" }) {
  const theme = useTheme();
  if (!text) return null;
  const color = { danger: theme.danger, calm: theme.calm, alert: theme.alert }[tone];
  return <Text accessibilityLiveRegion="polite" style={{ color, fontSize: type.body }}>{text}</Text>;
}

const styles = StyleSheet.create({
  screen: { padding: space.l, gap: space.l, width: "100%", alignSelf: "center" },
  card: { borderRadius: radius.m, borderWidth: 1, padding: space.l, gap: space.m },
  button: { minHeight: TOUCH, paddingHorizontal: space.l, borderRadius: radius.l, flexDirection: "row",
    alignItems: "center", justifyContent: "center", gap: space.s },
  compact: { paddingHorizontal: space.m },
  buttonText: { fontSize: type.body, fontWeight: "600" },
  iconButton: { minWidth: TOUCH, minHeight: TOUCH, alignItems: "center", justifyContent: "center" },
  chip: { minHeight: 36, paddingHorizontal: space.m, borderRadius: radius.l, borderWidth: 1, justifyContent: "center" },
  chipText: { fontSize: type.small, fontWeight: "600" },
  chips: { gap: space.s, paddingVertical: space.xs },
  input: { minHeight: TOUCH, borderWidth: 1, borderRadius: radius.s, paddingHorizontal: space.m, fontSize: type.body },
  row: { flexDirection: "row", alignItems: "center", gap: space.s },
});
