const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string';
const id = value => text(value) && value.length > 0;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype']);

function requireField(valid, path) {
  if (!valid) throw new Error('Некорректное поле: ' + path);
}

export function isDiaryDate(value) {
  if (!text(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}

function safeTree(value) {
  if (Array.isArray(value)) return value.every(safeTree);
  if (record(value)) return Object.entries(value).every(([key, item]) => !unsafeKeys.has(key) && safeTree(item));
  return typeof value !== 'number' || finite(value);
}

export function hasDiaryShape(data) {
  const objects = (values, matches) => Array.isArray(values) &&
    values.every(value => record(value) && matches(value));
  const exercise = item => text(item.name) &&
    (item.reps === undefined || text(item.reps));
  return record(data) && data.version === 3 && safeTree(data) &&
    objects(data.plans, plan => id(plan.id) && text(plan.name) &&
      objects(plan.days, day => id(day.id) && text(day.name) && objects(day.ex, exercise))) &&
    record(data.sessions) && Object.values(data.sessions).every(session =>
      record(session) && isDiaryDate(session.date) && typeof session.finished === 'boolean' &&
      objects(session.ex, item => exercise(item) && objects(item.rows, row => typeof row.done === 'boolean'))) &&
    objects(data.body, entry => isDiaryDate(entry.date)) &&
    (data.food === undefined || objects(data.food, item => isDiaryDate(item.date) && text(item.name))) &&
    (data.measurements === undefined || objects(data.measurements, item => isDiaryDate(item.date))) &&
    (data.profile === undefined || record(data.profile)) &&
    (data.water === undefined || record(data.water)) &&
    (data.nutritionGoals === undefined || record(data.nutritionGoals));
}

function numbers(item, keys, path, { blank = false, signed = false } = {}) {
  for (const key of keys) {
    const raw = item[key];
    if (raw === undefined || blank && raw === '') continue;
    const normalized = text(raw) && raw.trim() ? Number(raw.trim().replace(',', '.')) : raw;
    requireField(finite(normalized) && (signed || normalized >= 0), path + '.' + key);
    item[key] = normalized;
  }
}

function strings(item, keys, path) {
  for (const key of keys) requireField(item[key] === undefined || text(item[key]), path + '.' + key);
}

function items(list, path, action) {
  requireField(Array.isArray(list), path);
  list.forEach((item, i) => {
    const label = path + '[' + i + ']';
    requireField(record(item), label);
    action(item, label);
  });
}

function validateExercise(exercise, path, session) {
  requireField(text(exercise.name) && exercise.name.trim() !== '', path + '.name');
  strings(exercise, ['id', 'reps', 'svg', 'mode', 'note', 'superset'], path);
  numbers(exercise, ['sets', 'rest', 'seconds'], path);
  requireField(session && exercise.sets === undefined ||
    Number.isInteger(exercise.sets) && exercise.sets >= 1 && exercise.sets <= 30, path + '.sets');
  if (session || exercise.rows !== undefined) {
    items(exercise.rows, path + '.rows', (row, label) => {
      requireField(typeof row.done === 'boolean', label + '.done');
      strings(row, ['kind'], label);
      numbers(row, ['w', 'r', 'rir', 'seconds', 'distance', 'resistance'], label, { blank: true });
    });
  }
}

function diary(data) {
  requireField(record(data) && data.version === 3 && safeTree(data), 'version');
  strings(data, ['active', 'theme', 'accent'], 'diary');
  numbers(data, ['rest', 'revision'], 'diary');
  requireField(data.revision === undefined || Number.isSafeInteger(data.revision), 'revision');
  items(data.plans, 'plans', (plan, path) => {
    requireField(id(plan.id) && text(plan.name), path);
    items(plan.days, path + '.days', (day, label) => {
      requireField(id(day.id) && text(day.name), label);
      strings(day, ['focus'], label);
      items(day.ex, label + '.ex', (exercise, key) => validateExercise(exercise, key, false));
    });
  });
  requireField(record(data.sessions), 'sessions');
  for (const [key, session] of Object.entries(data.sessions)) {
    const [date, plan, day, extra] = key.split('|');
    requireField(record(session) && isDiaryDate(date) && session.date === date &&
      id(plan) && id(day) && extra === undefined &&
      (session.plan === undefined || session.plan === plan) &&
      (session.day === undefined || session.day === day) &&
      typeof session.finished === 'boolean', 'sessions.' + key);
    session.plan ??= plan;
    session.day ??= day;
    strings(session, ['name', 'note', 'originalDate'], 'session');
    numbers(session, ['startedAt', 'endedAt', 'updatedAt'], 'session');
    items(session.ex, 'session.ex', (exercise, path) => validateExercise(exercise, path, true));
  }
  items(data.body, 'body', (entry, path) => {
    requireField(isDiaryDate(entry.date) && entry.w !== undefined, path);
    numbers(entry, ['w'], path);
  });
  items(data.measurements ?? [], 'measurements', (entry, path) => {
    requireField(isDiaryDate(entry.date), path + '.date');
    numbers(entry, ['weight', 'chest', 'waist', 'hips', 'arm', 'thigh', 'calf'], path, { blank: true });
  });
  items(data.food ?? [], 'food', (entry, path) => {
    requireField(isDiaryDate(entry.date) && text(entry.name), path);
    strings(entry, ['id', 'meal'], path);
    numbers(entry, ['k', 'p', 'f', 'c'], path, { blank: true });
  });
  if (data.water !== undefined) {
    requireField(record(data.water) && Object.keys(data.water).every(isDiaryDate), 'water');
    numbers(data.water, Object.keys(data.water), 'water');
  }
  if (data.nutritionGoals !== undefined) {
    requireField(record(data.nutritionGoals), 'nutritionGoals');
    numbers(data.nutritionGoals, ['k', 'p', 'f', 'c'], 'nutritionGoals');
  }
  if (data.profile !== undefined) {
    requireField(record(data.profile), 'profile');
    strings(data.profile, ['name', 'goal'], 'profile');
    numbers(data.profile, ['height', 'weight'], 'profile', { blank: true });
  }
  return data;
}

export function legacyDiary(data, base) {
  requireField(record(data) && safeTree(data), 'gym-v2');
  const sessions = {};
  for (const [key, entry] of Object.entries(data)) {
    const [date, dayIndex, extra] = key.split('|');
    const day = /^\d+$/.test(dayIndex ?? '') && base.days[Number(dayIndex)];
    requireField(isDiaryDate(date) && day && extra === undefined && record(entry), key);
    for (const [field,value] of Object.entries(entry)) {
      const match = /^(\d+)-(\d+)-(w|r|done)$/.exec(field);
      requireField(match && day.ex[Number(match[1])] && Number(match[2]) < 30, key + '.' + field);
      if (match[3] === 'done') requireField(typeof value === 'boolean', key + '.' + field);
    }
    const ex = day.ex.map((exercise, i) => {
      const previous = Object.keys(entry).filter(field => field.startsWith(i + '-'));
      const positions = previous.map(field => Number(field.split('-')[1])).filter(Number.isSafeInteger);
      const count = Math.max(exercise.sets, positions.length ? Math.max(...positions) + 1 : 0);
      const rows = Array.from({ length: count }, (_, j) => ({
        w: entry[i + '-' + j + '-w'] ?? '',
        r: entry[i + '-' + j + '-r'] ?? '',
        done: entry[i + '-' + j + '-done'] === true,
      }));
      return { ...exercise, rows };
    });
    sessions[date + '|' + base.id + '|' + day.id] = {
      date, plan: base.id, day: day.id, name: day.name, ex, finished: false,
    };
  }
  return { version: 3, active: base.id, plans: [base], sessions, body: [], rest: 90 };
}

const imageData = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/]+={0,2})$/i;
const rasterType = /^image\/(?:jpeg|png|webp|gif|avif|heic|heif|bmp|tiff)$/i;

export function canDisplayPhoto(mime) {
  return rasterType.test(mime);
}

export function parsePhotos(value) {
  const records = [];
  items(value, 'photos', (photo, path) => {
    const match = text(photo.data) && imageData.exec(photo.data);
    requireField(id(photo.id) && isDiaryDate(photo.date) && match, path);
    atob(match[2]);
    records.push({ id: photo.id, date: photo.date, data: photo.data });
  });
  return records;
}

export function photoBlob(photo) {
  const [, mime, encoded] = imageData.exec(photo.data);
  return new Blob([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], { type: mime });
}

export function parseBackup(raw, base) {
  const file = JSON.parse(raw);
  requireField(record(file) && safeTree(file), 'backup');
  if (file.format === 'gym-photos-v1') return { state: null, photos: parsePhotos(file.photos) };
  const data = file.format === 'gym-full-v1' ? file.state :
    file.version === undefined && file.format === undefined ? legacyDiary(file, base) : file;
  const state = diary(data);
  const inline = parsePhotos(state.progressPhotos ?? []);
  const photos = file.format === 'gym-full-v1' ? [...inline, ...parsePhotos(file.photos)] : inline;
  delete state.progressPhotos;
  delete state.revision;
  return { state, photos };
}
