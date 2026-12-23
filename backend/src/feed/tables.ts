import { query } from '../db/pool';

const TABLES = `
CREATE TABLE IF NOT EXISTS feed_posts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id   UUID NOT NULL REFERENCES seller_stores(id) ON DELETE CASCADE,
  author_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       VARCHAR(8) NOT NULL CHECK (kind IN ('post', 'story')),
  caption    VARCHAR(600),
  product_id UUID REFERENCES seller_products(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_feed_posts_kind ON feed_posts(kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feed_posts_store ON feed_posts(store_id, created_at DESC);
CREATE TABLE IF NOT EXISTS feed_media (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id    UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  position   INT NOT NULL,
  kind       VARCHAR(8) NOT NULL CHECK (kind IN ('image', 'video')),
  url        TEXT NOT NULL,
  poster_url TEXT,
  width      INT,
  height     INT
);
CREATE INDEX IF NOT EXISTS idx_feed_media_post ON feed_media(post_id, position);
CREATE TABLE IF NOT EXISTS feed_likes (
  post_id    UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS feed_comments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id    UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       VARCHAR(500) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feed_comments_post ON feed_comments(post_id, created_at);
CREATE TABLE IF NOT EXISTS feed_story_views (
  post_id    UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS feed_hidden_stores (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  store_id   UUID NOT NULL REFERENCES seller_stores(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, store_id)
);
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS post_id UUID REFERENCES feed_posts(id) ON DELETE SET NULL;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS comment_id UUID REFERENCES feed_comments(id) ON DELETE SET NULL;
ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS views INT NOT NULL DEFAULT 0;
`;

export async function ensureFeedTables(): Promise<void> {
  try {
    await query(TABLES);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[feed] could not prepare the feed tables', err);
  }
}
