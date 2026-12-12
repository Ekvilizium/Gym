import { useEffect, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { appleLogin, cloud, confirmCode, emailCode, googleLogin, useUser } from '../../services/auth';
import { enableSync, syncEnabled, synchronize, syncStamp, watchSync } from '../../services/sync';
import { Button, Card, Field, Heading, Label, Page } from '../../ui/theme';

export function Account() {
  const user = useUser();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState(syncEnabled);
  const [report, setReport] = useState('none');
  useEffect(() => watchSync(setReport), []);
  const stamp = syncStamp();

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await action(); }
    catch { setMessage('Действие не завершилось. Проверь интернет, код и настройки провайдера.'); }
    finally { setBusy(false); }
  }

  const upload = (choice?: 'device' | 'cloud') => run(async () => { if (user) await synchronize(user.id, choice); });
  return <Page><Heading title="Аккаунт" />
    {!cloud ? <Card><Label weight="800">Локальный дневник</Label><Label muted>Для входа и облачной копии этой сборке нужен подключённый проект Supabase.</Label></Card> : user ? <>
      <Card><Label weight="800">{user.email ?? 'Аккаунт GYM'}</Label><Label muted>Облако хранит дневник. Фото остаются в приватной галерее телефона.</Label>
        <Button label={sync ? 'Отключить автосинхронизацию' : 'Включить автосинхронизацию'} onPress={() => { enableSync(!sync); setSync(!sync); if (!sync) void upload(); }} />
        <Button label="Синхронизировать сейчас" disabled={busy} onPress={() => void upload()} />
        <Label muted>{report === 'offline' ? 'Связь не установлена. При включённой синхронизации попытка повторится.' : stamp ? `Последняя копия · ${new Date(stamp.time).toLocaleString('ru-RU')}` : 'Облачная копия ещё не подтверждена'}</Label>
        {report === 'conflict' && <><Label>На телефоне и в облаке разные версии дневника. Выбери, какую сохранить.</Label>
          <Button label="Загрузить с телефона" onPress={() => Alert.alert('Заменить облачную копию?', 'Будет сохранён дневник с телефона.', [{ text: 'Назад' }, { text: 'Загрузить', onPress: () => void upload('device') }])} />
          <Button label="Восстановить из облака" onPress={() => Alert.alert('Восстановить дневник?', 'Сначала сохраним резервную копию на телефоне.', [{ text: 'Назад' }, { text: 'Восстановить', onPress: () => void upload('cloud') }])} />
        </>}
      </Card>
      <Button label="Выйти" disabled={busy} onPress={() => void run(async () => { const result = await cloud!.auth.signOut({ scope: 'local' }); if (result.error) throw result.error; })} />
      <Button label="Удалить аккаунт и облачные данные" kind="danger" disabled={busy} onPress={() => Alert.alert('Удалить аккаунт?', 'Вход и облачная копия будут удалены. Можно сохранить дневник файлом перед удалением.', [{ text: 'Отмена' }, { text: 'Удалить', style: 'destructive', onPress: () => void run(async () => {
        const result = await cloud!.rpc('gym_delete_native_account', { expected_user: user.id });
        if (result.error) throw result.error;
        await cloud!.auth.signOut({ scope: 'local' });
      }) }])} />
    </> : <Card><Label weight="800">Вход по почте</Label>
      {sent ? <><Label>Код отправлен на {sent}</Label><Field label="Одноразовый код" keyboardType="number-pad" autoComplete="one-time-code" value={code} onChangeText={setCode} />
        <Button label="Подтвердить код" kind="primary" disabled={busy || code.length < 6} onPress={() => void run(() => confirmCode(sent, code.trim()))} /><Button label="Указать другой адрес" onPress={() => setSent('')} />
      </> : <><Field label="Электронная почта" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" /><Button label="Получить код" kind="primary" disabled={busy || !email.includes('@')} onPress={() => void run(async () => { const address = email.trim().toLowerCase(); await emailCode(address); setSent(address); })} /></>}
      <Button label="Войти через Google" disabled={busy} onPress={() => void run(googleLogin)} />
      {Platform.OS === 'ios' && <Button label="Войти через Apple" disabled={busy} onPress={() => void run(appleLogin)} />}
    </Card>}
    {!!message && <Label>{message}</Label>}
  </Page>;
}
