-- Schema completo do domínio (F01). Features novas acrescentam 0NN_<feature>.sql se precisarem.
CREATE TABLE users (
  id text PRIMARY KEY,                       -- usr_xxxxxxxxxx
  name text NOT NULL,
  email text NOT NULL UNIQUE,                -- sempre minúsculo
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('organizer','participant')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,                       -- token aleatório 32 bytes base64url
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE events (
  id text PRIMARY KEY,                       -- evt_xxxxxxxxxx
  organizer_id text NOT NULL REFERENCES users(id),
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  venue text NOT NULL,
  capacity integer NOT NULL CHECK (capacity >= 1),
  price_cents integer NOT NULL CHECK (price_cents > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  published_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_organizer_idx ON events (organizer_id);

CREATE TABLE tickets (
  id text PRIMARY KEY,                       -- tkt_xxxxxxxxxx
  event_id text NOT NULL REFERENCES events(id),
  user_id text REFERENCES users(id),         -- null em compras da API de parceiros
  buyer_email text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('storefront','partner')),
  code text NOT NULL UNIQUE,                 -- 8 caracteres
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  price_cents integer NOT NULL CHECK (price_cents > 0),  -- preço congelado na compra (R03)
  card_last4 text NOT NULL,
  gateway_outcome text NOT NULL CHECK (gateway_outcome IN ('approved','declined')),
  gateway_respond_at timestamptz NOT NULL,   -- quando o gateway simulado "responde"
  gateway_responded_at timestamptz,
  checked_in_at timestamptz,                 -- check-in não é status (R10)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_pending_due_idx ON tickets (gateway_respond_at) WHERE status = 'pending';
CREATE INDEX tickets_user_idx ON tickets (user_id);
