-- 배포 때 BAZE 가 이 파일을 D1 에 적용한다. 바꿀 때는 기존 표를 지우지 말고 더하기만 한다.
CREATE TABLE IF NOT EXISTS rate_limit (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 소유자가 /admin 에서 바꾸는 값(src/content.ts 의 settings). value 는 JSON. 없으면 content.ts 의 기본값.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

-- _base 의 /admin 견본이 쓰는 문의 표. 새 템플릿은 자기 표로 바꾸거나 지운다(아직 배포 전일 때만).
CREATE TABLE IF NOT EXISTS inquiry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  assignee TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 랭킹 닉네임. owner 는 그 이름을 쓰는 브라우저의 열쇠를 해시한 값이고, 이름을 바꾸면 NULL 이 되어 누구나 다시 쓸 수 있다.
CREATE TABLE IF NOT EXISTS ranking_player (
  name_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS ranking_player_owner ON ranking_player (owner);

-- 랭킹에 올린 게임 한 판. 순위는 이름마다 가장 높은 점수 하나로 매긴다.
CREATE TABLE IF NOT EXISTS ranking_run (
  id TEXT PRIMARY KEY,
  board TEXT NOT NULL,
  name_key TEXT NOT NULL,
  owner TEXT NOT NULL,
  points REAL NOT NULL,
  rounds INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS ranking_run_board ON ranking_run (board, name_key, points);
