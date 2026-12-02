-- Устройства с подпиской Web Push. Адрес подписки — длинная случайная ссылка пуш-сервиса, она и есть идентификатор.
CREATE TABLE devices (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  last_test_at INTEGER
);

-- Ближайшие напоминания устройства. Приложение заменяет весь список при каждой синхронизации,
-- отправленные удаляются, поэтому одно напоминание не уходит дважды.
CREATE TABLE reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL REFERENCES devices (endpoint) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tag TEXT NOT NULL,
  url TEXT NOT NULL,
  badge INTEGER
);

CREATE INDEX reminders_at ON reminders (at);
CREATE INDEX reminders_endpoint ON reminders (endpoint);
