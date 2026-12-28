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

-- 함께 하기 방. 시각은 모두 밀리초이고, 하루가 지난 방은 새 방을 만들 때 지운다.
CREATE TABLE IF NOT EXISTS room (
  code TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  variant TEXT NOT NULL,
  items INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'lobby',
  game INTEGER NOT NULL DEFAULT 0,
  round INTEGER NOT NULL DEFAULT 0,
  targets TEXT NOT NULL DEFAULT '[]',
  starts_at INTEGER NOT NULL DEFAULT 0,
  reveal_at INTEGER,
  token TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS room_created ON room (created_at);

CREATE TABLE IF NOT EXISTS room_player (
  room TEXT NOT NULL,
  id TEXT NOT NULL,
  seat INTEGER NOT NULL,
  name TEXT NOT NULL,
  hand TEXT NOT NULL DEFAULT '[]',
  used TEXT,
  ready TEXT,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (room, id)
);

CREATE TABLE IF NOT EXISTS room_guess (
  room TEXT NOT NULL,
  game INTEGER NOT NULL,
  round INTEGER NOT NULL,
  seat INTEGER NOT NULL,
  guess TEXT NOT NULL,
  item TEXT,
  shown INTEGER NOT NULL,
  points INTEGER NOT NULL,
  PRIMARY KEY (room, game, round, seat)
);

-- round 는 방해를 받는 라운드다. 여러 번 보낼 수 있지만 한 사람이 같은 방해를 두 번 받지는 않는다.
CREATE TABLE IF NOT EXISTS room_attack (
  room TEXT NOT NULL,
  game INTEGER NOT NULL,
  round INTEGER NOT NULL,
  from_seat INTEGER NOT NULL,
  to_seat INTEGER NOT NULL,
  item TEXT NOT NULL,
  PRIMARY KEY (room, game, round, to_seat, item)
);

-- AI 가 이름을 한 번 보고 내린 답. 같은 이름을 다시 묻지 않는다.
CREATE TABLE IF NOT EXISTS name_check (
  name_key TEXT PRIMARY KEY,
  blocked INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS name_check_created ON name_check (created_at);

-- 어워드를 모으는 계정. 이메일과 전화번호는 받지 않는다. 비밀번호와 복구 코드는 되돌릴 수 없는 값으로만 남는다.
-- owner 는 이 계정이 랭킹에서 쓰는 ranking_player.owner, progress 는 색·아이템 기록과 받은 어워드(JSON)다.
CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  recovery TEXT NOT NULL,
  owner TEXT NOT NULL UNIQUE,
  progress TEXT NOT NULL DEFAULT '{}',
  stamp TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 로그인한 브라우저. 토큰은 해시로만 남고 시각은 밀리초다.
CREATE TABLE IF NOT EXISTS account_session (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS account_session_account ON account_session (account);

-- 이미 어워드에 센 게임. 같은 게임을 두 번 세지 않는다.
CREATE TABLE IF NOT EXISTS account_game (
  account TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (account, id)
) WITHOUT ROWID;
