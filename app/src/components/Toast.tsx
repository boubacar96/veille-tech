import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { radius, space, type, useTheme } from "../theme";

const ToastContext = createContext<(text: string) => void>(() => {});

/** A short confirmation at the bottom of the screen ("Lien copié", "Gardé"…). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((next: string) => {
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setText(null), 2500);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {text && (
        <View pointerEvents="none" style={styles.wrap}>
          <View accessibilityRole="alert" accessibilityLiveRegion="polite"
            style={[styles.toast, { backgroundColor: theme.text }]}>
            <Text style={[styles.text, { color: theme.bg }]}>{text}</Text>
          </View>
        </View>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 104, alignItems: "center" },
  toast: { paddingVertical: space.s, paddingHorizontal: space.l, borderRadius: radius.l },
  text: { fontSize: type.body, fontWeight: "600" },
});
