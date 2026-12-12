import type { CustomExercise, Food, Meal, Measurement, Photo } from '../domain/model';
import { all, first, run, transaction } from './db';

export const customExercises = () => all<{ data: string }>('SELECT data FROM custom_exercises').map(row => JSON.parse(row.data) as CustomExercise);
export const favoriteExercises = () => new Set(all<{ id: string }>('SELECT id FROM favorite_exercises').map(row => row.id));
export const saveExercise = (exercise: CustomExercise) => transaction(() => run('INSERT OR REPLACE INTO custom_exercises VALUES(?,?)', exercise.id, JSON.stringify(exercise)));
export const toggleFavorite = (id: string) => transaction(() => {
  if (!run('DELETE FROM favorite_exercises WHERE id=?', id).changes) run('INSERT INTO favorite_exercises VALUES(?)', id);
});

export const meals = (date: string) => all<{ data: string }>('SELECT data FROM meals WHERE date=?', date).map(row => JSON.parse(row.data) as Meal);
export const foods = () => all<{ data: string }>('SELECT data FROM foods').map(row => JSON.parse(row.data) as Food);
export function writeMeal(meal: Meal) { run('INSERT OR REPLACE INTO meals VALUES(?,?,?)', meal.id, meal.date, JSON.stringify(meal)); }
export const saveMeal = (meal: Meal) => transaction(() => writeMeal(meal));
export const removeMeal = (id: string) => transaction(() => run('DELETE FROM meals WHERE id=?', id));
export const saveFood = (food: Food) => transaction(() => run('INSERT OR REPLACE INTO foods VALUES(?,?)', food.id, JSON.stringify(food)));
export const water = (date: string) => first<{ ml: number }>('SELECT ml FROM water WHERE date=?', date)?.ml ?? 0;
export const addWater = (date: string, ml: number) => transaction(() => run('INSERT OR REPLACE INTO water VALUES(?,?)', date, Math.max(0, water(date) + ml)));

export const measurements = (name?: string) => all<Measurement>('SELECT * FROM measurements WHERE ? IS NULL OR name=? ORDER BY date DESC,rowid DESC LIMIT 300', name ?? null, name ?? null);
export const saveMeasurement = (m: Measurement) => transaction(() => run('INSERT OR REPLACE INTO measurements VALUES(?,?,?,?,?)', m.id, m.date, m.name, m.value, m.unit));
export const removeMeasurement = (id: string) => transaction(() => run('DELETE FROM measurements WHERE id=?', id));

export const photos = () => all<Photo>('SELECT id,date,file,thumbnail,measurement_id AS measurementId FROM photos ORDER BY date DESC,rowid DESC');
export const savePhoto = (photo: Photo) => transaction(() => run('INSERT OR REPLACE INTO photos VALUES(?,?,?,?,?)', photo.id, photo.date, photo.file, photo.thumbnail, photo.measurementId));
export const removePhoto = (id: string) => transaction(() => run('DELETE FROM photos WHERE id=?', id));
