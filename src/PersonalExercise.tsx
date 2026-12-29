import { useState } from 'react';
import { Button, Sheet } from './design/components';
import { lookup, normalize, equipmentLabels, database, type CatalogItem } from './exerciseDatabase';
import { update } from './training';
const modes = {
  strength: 'Вес и повторения',
  body: 'Свой вес',
  cardio: 'Кардио',
  time: 'На время',
  interval: 'Интервалы',
};
const groups = [...new Set(database.map((x) => x.primary))].sort((a, b) => a.localeCompare(b, 'ru'));
export default function PersonalExercise({
  initial,
  close,
  created,
}: {
  initial: string;
  close: () => void;
  created: (name: string) => void;
}) {
  const [name, set] = useState(initial),
    [primary, group] = useState('Грудь'),
    [secondary, other] = useState<string[]>([]),
    [mode, kind] = useState<CatalogItem['mode']>('strength'),
    [equipment, gear] = useState('machine'),
    [busy, lock] = useState(false);
  const clean = name.trim().replace(/\s+/g, ' ');
  const duplicate = lookup(clean);
  return (
    <Sheet title="Своё упражнение" onClose={close}>
      <form
        className="suite"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || duplicate || !normalize(clean)) return;
          lock(true);
          const ok = await update((t) => {
            if (t.custom?.some((x) => normalize(x.name) === normalize(clean))) throw Error();
            (t.custom ??= []).push({
              name: clean,
              id: 'personal-' + crypto.randomUUID(),
              primary,
              secondary: secondary.filter((n) => n !== primary),
              mode,
              equipment,
              images: [],
              english: '',
              category: 'personal',
            });
          });
          lock(false);
          if (ok) created(clean);
        }}
      >
        <label>
          Название упражнения
          <input
            maxLength={90}
            value={name}
            required
            placeholder="Например, жим в тренажёре № 7"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {duplicate && <p role="status">Уже есть в каталоге · {duplicate.name}</p>}
        <label>
          Основная группа
          <select value={primary} onChange={(e) => group(e.target.value)}>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label>
          Оборудование
          <select value={equipment} onChange={(e) => gear(e.target.value)}>
            {Object.entries(equipmentLabels).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Как записывать
          <select value={mode} onChange={(e) => kind(e.target.value as CatalogItem['mode'])}>
            {Object.entries(modes).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <details>
          <summary>Дополнительные мышцы</summary>
          <div className="twins">
            {groups
              .filter((n) => n !== primary)
              .map((n) => (
                <label key={n}>
                  <input
                    type="checkbox"
                    checked={secondary.includes(n)}
                    onChange={(e) =>
                      other(e.target.checked ? [...secondary, n] : secondary.filter((x) => x !== n))
                    }
                  />{' '}
                  {n}
                </label>
              ))}
          </div>
        </details>
        <small>Упражнение появится в твоём каталоге, редакторе программ и тренировках.</small>
        <Button disabled={busy || !!duplicate || !normalize(clean)} type="submit" tone="primary">
          Сохранить упражнение
        </Button>
      </form>
    </Sheet>
  );
}
