// Намерение «начать тренировку» от кнопки в навигации или ярлыка приложения.
// Передаётся сигналом, а не адресом: адрес с параметром терялся при замене записи истории.
let pending = false
const listeners = new Set<() => void>()
export function askStart() { pending = true; listeners.forEach(listener => listener()) }
/** Забирает намерение: true вернётся только одному получателю. */
export function takeStart() { const value = pending; pending = false; return value }
export const onStart = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
