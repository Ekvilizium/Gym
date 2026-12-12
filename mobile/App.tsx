import { Component, useEffect, useLayoutEffect, useState, type PropsWithChildren } from 'react';
import { useColorScheme } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';
import { settings, saveSettings, setStorageScope, useRevision } from './src/data/db';
import { seedPlans } from './src/data/workouts';
import { Dashboard, WorkoutHub } from './src/features/dashboard/Dashboard';
import { SessionScreen } from './src/features/workouts/Session';
import { Programs } from './src/features/programs/Programs';
import { ExercisePicker } from './src/features/exercises/Exercises';
import { History, Progress } from './src/features/progress/Progress';
import { Recovery } from './src/features/progress/Recovery';
import { Nutrition } from './src/features/nutrition/Nutrition';
import { Measurements, Photos, Profile, Settings } from './src/features/profile/Profile';
import { Backup } from './src/features/backup/Backup';
import { Account } from './src/features/account/Account';
import { useUser } from './src/services/auth';
import { synchronize, syncEnabled } from './src/services/sync';
import { Button, Card, Heading, Label, Page, ThemeProvider, dark, light, useTheme } from './src/ui/theme';
import type { Routes, Tabs } from './src/ui/routes';

const Stack = createNativeStackNavigator<Routes>();
const Tab = createBottomTabNavigator<Tabs>();
const icons: Record<keyof Tabs, string> = {
  Today: 'M3 10l9-7 9 7v10h-6v-6H9v6H3Z',
  Workout: 'M3 9v6m3-8v10m12-10v10m3-8v6M6 12h12',
  Progress: 'M4 4v16h16M7 15l4-4 4 2 5-6m-5 0h5v5',
  Nutrition: 'M5 4v7c0 2 4 2 4 0V4M7 13v8M18 4c-4 2-4 9 0 9h1m0-9v17',
  Profile: 'M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
};

function MainTabs() {
  const t = useTheme();
  return <Tab.Navigator screenOptions={({ route }) => ({
    headerTitle: 'GYM JOURNAL', headerTitleStyle: { fontWeight: '800' },
    tabBarActiveTintColor: t.accent, tabBarInactiveTintColor: t.muted,
    tabBarStyle: { backgroundColor: t.panel, borderTopColor: t.border }, tabBarLabelStyle: { fontWeight: '700' },
    tabBarIcon: ({ color, size }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={icons[route.name]} fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" /></Svg>,
    tabBarHideOnKeyboard: true,
  })}>
    <Tab.Screen name="Today" component={Dashboard} options={{ title: 'Сегодня' }} />
    <Tab.Screen name="Workout" component={WorkoutHub} options={{ title: 'Тренировка' }} />
    <Tab.Screen name="Progress" component={Progress} options={{ title: 'Прогресс' }} />
    <Tab.Screen name="Nutrition" component={Nutrition} options={{ title: 'Питание' }} />
    <Tab.Screen name="Profile" component={Profile} options={{ title: 'Профиль' }} />
  </Tab.Navigator>;
}

function Gym({ scope }: { scope: string | null }) {
  const revision = useRevision();
  const scheme = useColorScheme();
  const prefs = settings();
  const t = prefs.theme === 'system' ? scheme === 'dark' ? dark : light : prefs.theme === 'dark' ? dark : light;
  const [ready, setReady] = useState(false);
  useEffect(() => { seedPlans(); setReady(true); }, []);
  useEffect(() => {
    if (!scope || !ready) return;
    const sync = () => { if (syncEnabled()) void synchronize(scope); };
    const delay = setTimeout(sync, 1800);
    const retry = setInterval(sync, 30000);
    return () => { clearTimeout(delay); clearInterval(retry); };
  }, [revision, ready, scope]);
  const baseTheme = t.dark ? DarkTheme : DefaultTheme;
  return <ThemeProvider value={t}><StatusBar style={t.dark ? 'light' : 'dark'} />
    <NavigationContainer theme={{ ...baseTheme, colors: { ...baseTheme.colors, background: t.bg, card: t.panel, text: t.text, primary: t.accent, border: t.border } }}>
      {!ready ? <Page unframed><Label>Открываем дневник…</Label></Page> : !prefs.onboarded ? <Page unframed><Heading title="GYM Journal" subtitle="Тренировочный дневник" /><Card>
        <Label>Начни тренировку по готовой программе или собери свою. Аккаунт можно подключить позже.</Label>
        <Button label="Открыть дневник" kind="primary" onPress={() => saveSettings({ onboarded: true })} />
      </Card></Page> : <Stack.Navigator screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="Tabs" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen name="Session" component={SessionScreen} options={{ title: 'Тренировка' }} />
        <Stack.Screen name="Programs" component={Programs} options={{ title: 'Программы' }} />
        <Stack.Screen name="Exercises" options={{ title: 'Каталог' }}>{() => <ExercisePicker />}</Stack.Screen>
        <Stack.Screen name="History" component={History} options={{ title: 'История' }} />
        <Stack.Screen name="Recovery" component={Recovery} options={{ title: 'Восстановление' }} />
        <Stack.Screen name="Photos" component={Photos} options={{ title: 'Галерея' }} />
        <Stack.Screen name="Measurements" component={Measurements} options={{ title: 'Замеры' }} />
        <Stack.Screen name="Settings" component={Settings} options={{ title: 'Настройки' }} />
        <Stack.Screen name="Backup" component={Backup} options={{ title: 'Управление данными' }} />
        <Stack.Screen name="Account" component={Account} options={{ title: 'Аккаунт' }} />
      </Stack.Navigator>}
    </NavigationContainer>
  </ThemeProvider>;
}

class Boundary extends Component<PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Page unframed><Heading title="Не удалось открыть дневник" /><Button label="Повторить" onPress={() => this.setState({ failed: false })} /></Page> : this.props.children; }
}

function ScopedGym() {
  const user = useUser();
  const scope = user?.id ?? null;
  const [applied, setApplied] = useState<string | null>();
  useLayoutEffect(() => { if (user !== undefined) { setStorageScope(scope); setApplied(scope); } }, [scope, user]);
  if (applied !== scope) return <Page unframed><Label>Открываем дневник…</Label></Page>;
  return <Gym scope={scope} key={scope ?? 'guest'} />;
}

export default function App() { return <SafeAreaProvider><Boundary><ScopedGym /></Boundary></SafeAreaProvider>; }
