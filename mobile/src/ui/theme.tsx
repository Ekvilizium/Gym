import { createContext, useContext, type PropsWithChildren, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const dark = { dark: true, bg: '#101816', panel: '#192521', raised: '#23312c', border: '#35443d', text: '#f0f5ee', muted: '#a7b9ac', accent: '#c3f48f', ink: '#172113', danger: '#ffaca6' };
export const light = { dark: false, bg: '#f0f4ed', panel: '#ffffff', raised: '#e8eee6', border: '#cbd7cc', text: '#18221d', muted: '#475b50', accent: '#2f6037', ink: '#ffffff', danger: '#9b251d' };
const Context = createContext(dark);
export const useTheme = () => useContext(Context);
export const ThemeProvider = Context.Provider;

export function Page({ children, testID, unframed }: PropsWithChildren<{ testID?: string; unframed?: boolean }>) {
  const t = useTheme();
  return <SafeAreaView edges={unframed ? ['top', 'bottom', 'left', 'right'] : ['left', 'right']} style={{ flex: 1, backgroundColor: t.bg }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView testID={testID} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function Heading({ title, subtitle }: { title: string; subtitle?: string }) {
  return <View style={{ gap: 3 }}><Label size={32} weight="800">{title}</Label>{subtitle && <Label muted>{subtitle}</Label>}</View>;
}

export function Label({ children, size = 15, muted = false, weight = '500', color }: PropsWithChildren<{ size?: number; muted?: boolean; weight?: '500' | '600' | '700' | '800'; color?: string }>) {
  const t = useTheme();
  return <Text style={{ color: color ?? (muted ? t.muted : t.text), fontSize: size, fontWeight: weight }}>{children}</Text>;
}

export function Card({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  const t = useTheme();
  return <View style={[styles.card, { backgroundColor: t.panel, borderColor: t.border }, style]}>{children}</View>;
}

export function Row({ children }: PropsWithChildren) { return <View style={styles.row}>{children}</View>; }

export function Button({ label, onPress, kind = 'secondary', disabled, testID }: { label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; testID?: string }) {
  const t = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, { backgroundColor: kind === 'primary' ? t.accent : t.raised, opacity: disabled ? .45 : pressed ? .72 : 1 }]}>
    <Text style={{ color: kind === 'primary' ? t.ink : kind === 'danger' ? t.danger : t.text, fontSize: 14, fontWeight: '700', textAlign: 'center' }}>{label}</Text>
  </Pressable>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const t = useTheme();
  return <View style={{ gap: 4, minWidth: 65 }}><Label size={12} muted>{label}</Label><TextInput {...props} accessibilityLabel={label}
    placeholderTextColor={t.muted} style={[styles.field, { color: t.text, borderColor: t.border, backgroundColor: t.bg }, props.style]} /></View>;
}

export function Empty({ children }: { children: ReactNode }) { return <Card><Label muted>{children}</Label></Card>; }

export function Metric({ label, value }: { label: string; value: string | number }) {
  return <View style={{ flexGrow: 1, minWidth: 90, gap: 2 }}><Label size={24} weight="800">{value}</Label><Label size={12} muted>{label}</Label></View>;
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 44, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  card: { padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, gap: 10 },
  button: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
  field: { minHeight: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, fontSize: 16, paddingHorizontal: 10, paddingVertical: 8 },
});
