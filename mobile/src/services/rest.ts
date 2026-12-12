import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { settings } from '../data/db';
import { timer } from '../data/workouts';

const identifier = 'gym-rest';
const silentChannel = 'gym-rest-silent';
let queue = Promise.resolve();

Notifications.setNotificationHandler({ handleNotification: async () => ({
  shouldShowBanner: true, shouldShowList: true, shouldPlaySound: settings().sound, shouldSetBadge: false,
}) });

export async function requestAlerts() {
  if (Platform.OS === 'android') await Promise.all([
    Notifications.setNotificationChannelAsync(identifier, { name: 'Звук таймера и напоминаний', importance: Notifications.AndroidImportance.HIGH, sound: 'default' }),
    Notifications.setNotificationChannelAsync(silentChannel, { name: 'Без звука', importance: Notifications.AndroidImportance.DEFAULT, sound: null }),
  ]);
  const status = await Notifications.requestPermissionsAsync();
  return status.granted;
}

export function syncRestAlert() {
  queue = queue.then(async () => {
    await Notifications.cancelScheduledNotificationAsync(identifier);
    const end = timer()?.ends;
    const prefs = settings();
    if (!prefs.alerts || !end || end <= Date.now() || !(await Notifications.getPermissionsAsync()).granted) return;
    await Notifications.scheduleNotificationAsync({ identifier,
      content: { title: 'Отдых окончен', body: 'Можно переходить к следующему подходу.', sound: prefs.sound },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(end), channelId: prefs.sound ? identifier : silentChannel },
    });
  }).catch(() => {});
  return queue;
}

export async function setWeeklyReminder(kind: 'training' | 'measurement', weekday: number | null, hour: number) {
  const id = `gym-reminder-${kind}`;
  const labels = { training: 'Тренировка по расписанию', measurement: 'Время записать замеры' };
  if (weekday === null) { await Notifications.cancelScheduledNotificationAsync(id); return true; }
  if (!(await requestAlerts())) return false;
  await Notifications.cancelScheduledNotificationAsync(id);
  await Notifications.scheduleNotificationAsync({ identifier: id, content: { title: labels[kind], sound: settings().sound },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour, minute: 0, channelId: settings().sound ? identifier : silentChannel },
  });
  return true;
}
