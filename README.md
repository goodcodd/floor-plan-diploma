# FloorPlan

Вебзастосунок для проєктування схем розміщення столів у залах закладів.
Проєкт використовує Next.js, Supabase і Python serverless-функцію з OR-Tools
для автоматичного усунення перетинів між столами.

## 1. Технології

- Next.js 16, React 19, TypeScript
- Supabase: Auth, PostgreSQL, Row Level Security, Realtime
- Konva / React Konva для canvas-редактора схеми
- Python 3.12 + OR-Tools для CP-SAT solver endpoint `/api/solve`
- Vercel AI Gateway, опціонально, для розширених AI-рекомендацій
- Biome для перевірки та форматування коду

## 2. Що потрібно встановити

Перед запуском мають бути встановлені:

- Node.js `20.9.0` або новіший
- npm
- Python `3.12`
- акаунт і проєкт у Supabase
- Vercel CLI, якщо потрібен повний локальний запуск разом із Python-функціями

Перевірка версій:

```bash
node -v
npm -v
python3 --version
```

## 3. Встановлення залежностей

У корені проєкту виконайте:

```bash
npm install
```

Python-залежність потрібна для solver-функції `/api/solve`:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Якщо застосунок запускається через Vercel, Python-залежності будуть
встановлені автоматично з `requirements.txt`.

## 4. Налаштування Supabase

1. Створіть новий проєкт у Supabase.
2. Відкрийте `Project Settings -> API`.
3. Скопіюйте:
   - Project URL
   - Publishable key
4. Відкрийте `Authentication -> Providers -> Email`.
5. Для локальної перевірки дипломного проєкту зручно тимчасово вимкнути
   підтвердження email або вручну підтвердити тестового користувача в
   `Authentication -> Users`.

### Застосування структури бази даних

У Supabase відкрийте `SQL Editor` і виконайте SQL-файли з папки
`supabase/migrations` у такому порядку:

```text
001_initial_schema.sql
001_seed_example.sql
002_rpc_create_establishment.sql
003_rls_hardening.sql
004_activity_log.sql
005_activity_log_batched_moves.sql
006_scheme_snapshots.sql
007_table_shape_rotation.sql
008_zones.sql
```

Ці файли створюють таблиці закладів, залів, схем, столів, зон, журнал дій,
знімки схем, функції та RLS-політики.

Альтернативно можна використати Supabase CLI, якщо проєкт уже підключений до CLI:

```bash
supabase db push
```

## 5. Змінні середовища

Створіть файл `.env.local` у корені проєкту:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY=your-publishable-key

# Optional: захист solver endpoint. Якщо змінна задана,
# запити до /api/solve мають передавати header x-solver-key.
# SOLVER_KEY=your-local-secret

# Optional: AI-рекомендації через Vercel AI Gateway.
# Без цих змінних модуль аналізу працює в детермінованому режимі.
# AI_GATEWAY_API_KEY=your-ai-gateway-key
# AI_GATEWAY_MODEL=openai/gpt-5.5
```

Важливо: код проєкту читає саме
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY`. Якщо копіюєте значення зі
старого `.env.example`, не використовуйте назву `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## 6. Запуск проєкту

### Швидкий запуск інтерфейсу

Цей варіант запускає Next.js-застосунок:

```bash
npm run dev
```

Відкрийте:

```text
http://localhost:3000
```

Головна сторінка перенаправить:

- на `/login`, якщо користувач не авторизований;
- на `/app`, якщо сесія вже активна.

### Повний локальний запуск, включно з Python API

Для перевірки endpoint'ів із папки `api` використовуйте Vercel CLI:

```bash
npm install -g vercel
vercel dev
```

Після запуску застосунок і serverless-функції будуть доступні за локальною
адресою, яку покаже Vercel CLI, зазвичай:

```text
http://localhost:3000
```

Перевірка health endpoint:

```bash
curl http://localhost:3000/api/health
```

Очікувана відповідь:

```json
{ "ok": true }
```

Перевірка solver endpoint:

```bash
curl -X POST http://localhost:3000/api/solve \
  -H "Content-Type: application/json" \
  -d '{
    "canvasW": 1200,
    "canvasH": 800,
    "grid": 8,
    "timeLimitMs": 120,
    "nodes": [
      { "id": "t1", "x": 0, "y": 0, "w": 80, "h": 60 },
      { "id": "t2", "x": 40, "y": 20, "w": 80, "h": 60 }
    ]
  }'
```

Якщо задано `SOLVER_KEY`, додайте header:

```bash
-H "x-solver-key: your-local-secret"
```

## 7. Робота із застосунком

1. Відкрийте `/login`.
2. Увійдіть під користувачем Supabase Auth.
3. Перейдіть у розділ `Establishments`.
4. Створіть заклад.
5. Відкрийте створений заклад і створіть зал.
6. Відкрийте сторінку залу.
7. Додайте або відредагуйте столи, зони та параметри схеми.
8. Використовуйте автоматичну розкладку, щоб solver усував перетини.
9. За потреби запустіть AI-аналіз схеми. Без AI Gateway він усе одно виконає
   локальний аналіз правил.

## 8. Тестові дані

Для демонстрації можна використати файл:

```text
supabase/seed_demo_data.sql
```

Він створює RPC-функцію `seed_demo_data`, яка додає тестовий заклад, зали,
схеми та столи для поточного авторизованого користувача.

Короткий порядок:

1. Виконайте вміст `supabase/seed_demo_data.sql` у Supabase SQL Editor.
2. Дізнайтеся UUID тестового користувача в `Authentication -> Users`.
3. У SQL Editor виконайте:

```sql
select set_config(
  'request.jwt.claims',
  '{"sub":"YOUR-USER-UUID-HERE","role":"authenticated"}',
  true
);
select set_config('role', 'authenticated', true);
select seed_demo_data();
```

Після цього тестові дані з'являться в інтерфейсі для вказаного користувача.

## 9. Корисні команди

```bash
# Запуск у режимі розробки
npm run dev

# Production build
npm run build

# Запуск production build
npm run start

# Перевірка коду Biome
npm run lint

# Форматування коду
npm run format
```

## 10. Деплой

Проєкт розрахований на деплой у Vercel.

1. Створіть проєкт у Vercel із репозиторію.
2. У `Settings -> Environment Variables` додайте:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY`
   - `SOLVER_KEY`, якщо потрібен захист `/api/solve`
   - `AI_GATEWAY_API_KEY` або Vercel OIDC-налаштування, якщо потрібен AI Gateway
3. Переконайтеся, що в Supabase застосовані всі міграції.
4. Виконайте деплой.
5. Після деплою перевірте:

```bash
curl https://your-deployment.vercel.app/api/health
```

## 11. Типові проблеми

### Застосунок відкривається, але login не працює

Перевірте, що в `.env.local` вказані правильні:

```env
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY
```

Також перевірте, що користувач створений і підтверджений у Supabase Auth.

### Після входу немає закладів

Це нормальний стан для нового користувача. Створіть заклад через сторінку
`Establishments` або додайте демо-дані через `seed_demo_data`.

### Помилка під час роботи зі столами, залами або зонами

Найімовірніше, не застосовані всі SQL-міграції або користувач не є учасником
закладу. Повторно перевірте файли з `supabase/migrations`.

### `/api/solve` недоступний локально

Запускайте проєкт через:

```bash
vercel dev
```

Звичайний `npm run dev` призначений для Next.js-інтерфейсу і може не підняти
Python serverless-функції так само, як Vercel.

### AI-рекомендації не використовують модель

Це допустимо. Якщо `AI_GATEWAY_API_KEY` або `VERCEL_OIDC_TOKEN` не налаштовані,
застосунок автоматично використовує детермінований аналіз правил.

## 12. Структура проєкту

```text
api/                         Python serverless functions
docs/                        додаткова документація
src/app/                     Next.js App Router pages and server actions
src/components/floorplan/    редактор схеми залу
src/lib/supabase/            Supabase browser/server clients
src/lib/ai/                  аналіз схеми та AI-enrichment
supabase/migrations/         SQL-міграції бази даних
supabase/seed_demo_data.sql  демо-дані для захисту/перевірки
```

