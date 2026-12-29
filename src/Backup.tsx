import {Button, Card} from './design/components';
import {ScreenHeading} from './design/screens';
import { useState } from 'react';
import { defaultPlan } from './bootstrap';
import { parseBackup, parsePhotos, type EncodedPhoto } from './diary-format.js';
import { ask } from './diary-dialog.js';
import { GymMedia, type Photo } from './diary-media.js';
import { read } from './engine';
import { RECOVERY_KEY, readDiaryRaw, writeDiary } from './diary-store.js';
import type { AccountDiary } from './cloud/sync';

const today = () => new Date().toLocaleDateString('sv-SE');

export function downloadDiary(raw: string, name = 'gym-full-' + today() + '.json') {
  const url = URL.createObjectURL(new Blob([raw], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function fullCopy(raw: string, photos: Photo[]) {
  return JSON.stringify({
    format: 'gym-full-v1',
    created: new Date().toISOString(),
    state: JSON.parse(raw),
    photos: await Promise.all(photos.map(GymMedia.encodePhoto)),
  }, null, 2);
}

export async function exportLocalDiary(raw: string) {
  let copy = raw;
  try { copy = await fullCopy(raw, await GymMedia.photos()); } catch { /* Retain the original data if it cannot be packaged. */ }
  downloadDiary(copy, 'gym-local-' + today() + '.json');
}

export default function Backup({ damaged = false, account }: {damaged?: boolean; account?: AccountDiary}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function exportAll() {
    setBusy(true);
    setMessage('');
    try {
      const raw = readDiaryRaw();
      if (raw === null || !read(raw)) throw new Error('Нет данных');
      try {
        downloadDiary(await fullCopy(raw, account ? [] : await GymMedia.photos()));
        setMessage('Файл резервной копии подготовлен.');
      } catch {
        downloadDiary(raw);
        setMessage('Дневник выгружен. Фото из галереи недоступны для экспорта.');
      }
    } catch {
      setMessage('Не удалось подготовить копию.');
    } finally {
      setBusy(false);
    }
  }

  function exportDamaged() {
    try {
      const raw = localStorage.getItem(RECOVERY_KEY) ?? readDiaryRaw();
      if (raw !== null) downloadDiary(raw, 'gym-recovery-' + today() + '.json');
    } catch {
      setMessage('Исходные данные недоступны для скачивания.');
    }
  }

  async function exportBeforeImport() {
    try {
      const backup = await GymMedia.lastBackup();
      if (!backup) {
        setMessage('Копия до импорта пока не создана.');
        return;
      }
      let raw = backup.raw;
      try { raw = await fullCopy(raw, backup.records); } catch { /* Keep raw bytes on recovery. */ }
      downloadDiary(raw, 'gym-before-import-' + today() + '.json');
    } catch {
      setMessage('Копия до импорта недоступна.');
    }
  }

  async function restore(file: File) {
    setBusy(true);
    setMessage('');
    try {
      const incoming = parseBackup(await file.text(), defaultPlan);
      if (account) {
        if (!incoming.state) throw new Error('Копию фото можно восстановить в локальном дневнике.');
        if (await ask('Добавить записи из файла в аккаунт? Текущие записи сохранятся. Фото останутся в исходном файле.','Добавить')) {
          if (!await account.importLocal(JSON.stringify(incoming.state))) throw new Error('Записи из файла не добавились.');
          setMessage('Записи добавлены. Новые тренировки появятся в базе после синхронизации.');
        }
        return;
      }
      const before = readDiaryRaw();
      const label = incoming.state
        ? 'Заменить дневник данными из файла? Предыдущие записи будут доступны в резервной копии.'
        : 'Добавить фотографии из файла?';
      if (!await ask(label, 'Восстановить')) return;
      if (before !== readDiaryRaw()) throw new Error('Дневник изменился в другой вкладке. Выбери файл ещё раз.');
      const priorRaw = damaged ? localStorage.getItem(RECOVERY_KEY) ?? before : before;
      await GymMedia.saveBackup(priorRaw ?? '{}', await GymMedia.photos());
      let inline: EncodedPhoto[] = [];
      if (!damaged && before) inline = parsePhotos(JSON.parse(before).progressPhotos ?? []);
      await GymMedia.addPhotos([...inline,...incoming.photos].map(GymMedia.decodePhoto));
      if (incoming.state) {
        if (!await writeDiary(incoming.state, before).result) throw new Error('Дневник не заменён.');
        location.reload();
        return;
      }
      setMessage('Фотографии восстановлены.');
    } catch (error) {
      setMessage('Восстановление прервано. ' + (error instanceof Error ? error.message : 'Проверь резервную копию.'));
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <ScreenHeading title="Резервная копия"/>
    <Card>
      <h2>Все данные в одном файле</h2>
      <p>{account ? 'Тренировки, программы, питание, профиль и замеры.' : 'Тренировки, программы, питание, профиль, замеры и фотографии.'} Файл содержит личные данные.</p>
      {damaged
        ? <Button tone="primary" className="gym-full-button" onClick={exportDamaged}>Скачать повреждённые данные</Button>
        : <Button tone="primary" className="gym-full-button" disabled={busy} onClick={() => void exportAll()}>Скачать полную копию</Button>}
    </Card>
    <Card>
      <h2>Восстановление</h2>
      <p>{account ? 'Записи из файла добавляются к облачному дневнику. Фото останутся в исходном файле.' : 'Перед заменой дневника сохраняется копия. Существующие фотографии остаются.'}</p>
      {!account && <Button className="gym-full-button" disabled={busy} onClick={() => void exportBeforeImport()}>Копия до последнего импорта</Button>}
      <label>Восстановить из JSON
        <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void restore(file);
        }}/>
      </label>
    </Card>
    <p role="status">{busy ? 'Обработка…' : message}</p>
  </section>;
}
