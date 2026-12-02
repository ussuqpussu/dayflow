-- Сводка для виджета iPhone (Scriptable). Ключ — хэш секретного токена устройства, сам токен не хранится.
CREATE TABLE widgets (
  token_hash TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
