# Облачный дневник Gym

Веб-дневник требует входа через Google по обоим адресам `/Gym/` и `/Gym/next/`. Google возвращает пользователя на `/Gym/next/`. Сборка принимает публичные переменные репозитория `GYM_SUPABASE_URL` и `GYM_SUPABASE_PUBLISHABLE_KEY`. Настройка Google, миграция базы и проверка на iPhone описаны в [инструкции React-версии](https://github.com/Ekvilizium/Gym/blob/engine-next/docs/google-cloud.md).

Витрина компонентов с демонстрационными данными доступна по `/Gym/next/ui/`. Обе версии главного адреса используют один веб-пакет, а существующие ярлыки на оба адреса сохраняют назначение.

Файл `supabase/schema.sql` относится к ранней схеме общих снимков. Для входа через Google и версионной синхронизации тренировок используется миграция из инструкции выше.

# Apple Health
A native iOS target with HealthKit entitlement, usage descriptions and explicit authorization is required. GitHub Pages cannot access HealthKit directly. Test on a physical iPhone before enabling.
