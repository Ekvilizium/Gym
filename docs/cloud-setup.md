# Облачный дневник Gym

Синхронизацию использует React-версия из `engine-next`. Сборка Pages принимает публичные переменные репозитория `GYM_SUPABASE_URL` и `GYM_SUPABASE_PUBLISHABLE_KEY`. Настройка Google, миграция базы и проверка на iPhone описаны в [инструкции React-версии](https://github.com/Ekvilizium/Gym/blob/engine-next/docs/google-cloud.md).

Файл `supabase/schema.sql` относится к ранней схеме общих снимков. Для входа через Google и версионной синхронизации тренировок используется миграция из инструкции выше.

# Apple Health
A native iOS target with HealthKit entitlement, usage descriptions and explicit authorization is required. GitHub Pages cannot access HealthKit directly. Test on a physical iPhone before enabling.
