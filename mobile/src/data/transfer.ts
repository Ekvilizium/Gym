import { File, Paths } from 'expo-file-system';
import { photoFile } from '../services/media';
import type { Transfer } from '../domain/import';
import { all, first, id, profile, run, settings, storageScope, transaction } from './db';
import { customExercises, favoriteExercises, foods, measurements, photos } from './diary';
import { getSession, plans, writePlan, writeSession } from './workouts';
import type { Meal, Measurement } from '../domain/model';

export async function exportDiary(withPhotos = true): Promise<Transfer> {
  const diary: Transfer = {
    format: 'gym-native-v1', plans: plans(),
    sessions: all<{ id: string }>('SELECT id FROM sessions ORDER BY date').flatMap(row => getSession(row.id) ?? []),
    meals: all<{ data: string }>('SELECT data FROM meals').map(row => JSON.parse(row.data) as Meal),
    foods: foods(), water: all('SELECT date,ml FROM water'), measurements: all<Measurement>('SELECT * FROM measurements'),
    profile: { ...profile(), avatar: '' }, settings: settings(), exercises: customExercises(), favorites: [...favoriteExercises()], photos: [],
  };
  if (withPhotos) diary.photos = await Promise.all(photos().map(async photo => {
    const file = photoFile(photo.file);
    const extension = photo.file.split('.').at(-1) ?? 'jpg';
    return { ...photo, data: `data:image/${extension === 'jpg' ? 'jpeg' : extension};base64,${await file.base64()}` };
  }));
  return diary;
}

export const safetyCopyFile = () => new File(Paths.document, `gym-before-import-${storageScope() ?? 'guest'}.json`);

export async function saveSafetyCopy() {
  const file = safetyCopyFile();
  file.write(JSON.stringify(await exportDiary()));
  return file;
}

export async function importDiary(data: Transfer, replace: boolean, preservePhotos = false, isCurrent = () => true) {
  const scope = storageScope();
  if (replace) await saveSafetyCopy();
  if (storageScope() !== scope || !isCurrent()) throw new Error('The diary has changed');
  const written: File[] = [];
  try {
    const media = data.photos.flatMap(photo => {
      if (!replace && first('SELECT id FROM photos WHERE id=?', photo.id)) return [];
      const mime = /^data:image\/(jpe?g|png|webp|gif);base64,/.exec(photo.data)!;
      const extension = mime[1] === 'jpeg' ? 'jpg' : mime[1];
      const safeName = `imp-${id()}.${extension}`;
      const file = photoFile(safeName);
      file.write(photo.data.slice(mime[0].length), { encoding: 'base64' });
      written.push(file);
      return [{ ...photo, file: safeName }];
    });
    const deletedMedia = replace && !preservePhotos ? photos() : [];
    transaction(() => {
      if (replace) {
        if (!preservePhotos) run('DELETE FROM photos');
        for (const table of ['timers', 'sessions', 'plans', 'meals', 'foods', 'water', 'measurements', 'custom_exercises', 'favorite_exercises']) run(`DELETE FROM ${table}`);
      }
      data.plans.forEach(plan => { if (!first('SELECT id FROM plans WHERE id=?', plan.id)) writePlan(plan); });
      data.sessions.forEach(workout => {
        if (first('SELECT id FROM sessions WHERE id=?', workout.id)) return;
        const planId = workout.planId && first('SELECT id FROM plans WHERE id=?', workout.planId) ? workout.planId : null;
        const status = workout.status === 'active' && first("SELECT id FROM sessions WHERE status='active'") ? 'paused' : workout.status;
        writeSession({ ...workout, status, planId });
      });
      data.meals.forEach(item => run('INSERT OR IGNORE INTO meals VALUES(?,?,?)', item.id, item.date, JSON.stringify(item)));
      data.foods.forEach(item => run('INSERT OR IGNORE INTO foods VALUES(?,?)', item.id, JSON.stringify(item)));
      data.water.forEach(item => run('INSERT OR IGNORE INTO water VALUES(?,?)', item.date, item.ml));
      data.measurements.forEach(item => run('INSERT OR IGNORE INTO measurements VALUES(?,?,?,?,?)', item.id, item.date, item.name, item.value, item.unit));
      data.exercises.forEach(item => run('INSERT OR IGNORE INTO custom_exercises VALUES(?,?)', item.id, JSON.stringify(item)));
      data.favorites.forEach(item => run('INSERT OR IGNORE INTO favorite_exercises VALUES(?)', item));
      media.forEach(item => {
        const linked = item.measurementId && first('SELECT id FROM measurements WHERE id=?', item.measurementId) ? item.measurementId : null;
        run('INSERT INTO photos VALUES(?,?,?,?,?)', item.id, item.date, item.file, item.file, linked);
      });
      const before = settings();
      const person = profile();
      const activePlan = (replace || !before.activePlan) ? data.settings.activePlan ?? before.activePlan : before.activePlan;
      run('UPDATE settings SET data=? WHERE id=1', JSON.stringify({ ...before, ...data.settings, activePlan, onboarded: true }));
      run('UPDATE profiles SET data=? WHERE id=1', JSON.stringify({ ...person, ...data.profile, avatar: person.avatar }));
    });
    for (const item of deletedMedia) for (const name of new Set([item.file, item.thumbnail])) {
      try { const file = photoFile(name); if (file.exists) file.delete(); } catch { /* SQLite commit has already succeeded. */ }
    }
  } catch (error) {
    for (const file of written) { try { if (file.exists) file.delete(); } catch { /* Failed import has no database rows. */ } }
    throw error;
  }
}
