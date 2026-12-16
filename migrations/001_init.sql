-- 001_init: schema completo do MVP (F01). Não edite depois de mergeada; crie 002_*.sql.

CREATE TABLE users (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('participant', 'organizer')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE events (
  id           text PRIMARY KEY,
  organizer_id text NOT NULL REFERENCES users (id),
  name         text NOT NULL,
  starts_at    timestamptz NOT NULL,
  venue        text NOT NULL,
  capacity     int NOT NULL CHECK (capacity >= 1),
  price_cents  int NOT NULL CHECK (price_cents > 0),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz NULL
);

CREATE INDEX events_organizer_idx ON events (organizer_id);

CREATE TABLE tickets (
  id            text PRIMARY KEY,
  event_id      text NOT NULL REFERENCES events (id),
  user_id       text NULL REFERENCES users (id),
  buyer_email   text NOT NULL,
  code          char(8) NOT NULL UNIQUE,
  status        text NOT NULL CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  checked_in    boolean NOT NULL DEFAULT false,
  checked_in_at timestamptz NULL,
  price_cents   int NOT NULL,
  channel       text NOT NULL CHECK (channel IN ('web', 'partner')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_user_idx ON tickets (user_id);

CREATE TABLE payment_attempts (
  ticket_id    text PRIMARY KEY REFERENCES tickets (id),
  outcome      text CHECK (outcome IN ('approved', 'declined')),
  due_at       timestamptz NOT NULL,
  processed_at timestamptz NULL
);

CREATE INDEX payment_attempts_due_idx ON payment_attempts (due_at) WHERE processed_at IS NULL;
