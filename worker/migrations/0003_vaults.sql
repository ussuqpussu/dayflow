-- Зашифрованные данные для синхронизации между устройствами.
-- id выводится из кода синхронизации на устройстве; ключ шифрования сюда не попадает, сервер видит только шифротекст.
CREATE TABLE vaults (
  id TEXT PRIMARY KEY,
  blob TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
