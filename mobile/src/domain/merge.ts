export function importPreferences<T extends object>(defaults: T, current: T, incoming: Partial<T>, replace: boolean): T {
  const result = replace ? { ...defaults } : { ...current };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    const value = incoming[key];
    if (value !== undefined && (replace || Object.is(current[key], defaults[key]))) result[key] = value;
  }
  return result;
}
