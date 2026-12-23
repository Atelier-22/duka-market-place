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
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'feed_posts' AND column_name = 'like_count') THEN
    ALTER TABLE feed_posts ADD COLUMN like_count INT NOT NULL DEFAULT 0;
    UPDATE feed_posts p SET like_count = (SELECT count(*) FROM feed_likes l WHERE l.post_id = p.id);
  END IF;
END $do$;
CREATE OR REPLACE FUNCTION feed_count_likes() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE feed_posts SET like_count = like_count + 1 WHERE id = NEW.post_id;
  ELSE
    UPDATE feed_posts SET like_count = GREATEST(0, like_count - 1) WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END $fn$;
CREATE OR REPLACE TRIGGER feed_likes_count AFTER INSERT OR DELETE ON feed_likes FOR EACH ROW EXECUTE FUNCTION feed_count_likes();
ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS share_count INT NOT NULL DEFAULT 0;
ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS repost_count INT NOT NULL DEFAULT 0;
ALTER TABLE feed_comments ADD COLUMN IF NOT EXISTS like_count INT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS feed_reposts (
  post_id    UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_feed_reposts_user ON feed_reposts(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS feed_comment_likes (
  comment_id UUID NOT NULL REFERENCES feed_comments(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE OR REPLACE FUNCTION feed_count_reposts() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE feed_posts SET repost_count = repost_count + 1 WHERE id = NEW.post_id;
  ELSE
    UPDATE feed_posts SET repost_count = GREATEST(0, repost_count - 1) WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END $fn$;
CREATE OR REPLACE TRIGGER feed_count_reposts AFTER INSERT OR DELETE ON feed_reposts FOR EACH ROW EXECUTE FUNCTION feed_count_reposts();
CREATE OR REPLACE FUNCTION feed_count_comment_likes() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE feed_comments SET like_count = like_count + 1 WHERE id = NEW.comment_id;
  ELSE
    UPDATE feed_comments SET like_count = GREATEST(0, like_count - 1) WHERE id = OLD.comment_id;
  END IF;
  RETURN NULL;
END $fn$;
CREATE OR REPLACE TRIGGER feed_count_comment_likes AFTER INSERT OR DELETE ON feed_comment_likes FOR EACH ROW EXECUTE FUNCTION feed_count_comment_likes();
`;

export async function ensureFeedTables(): Promise<void> {
  try {
    await query(TABLES);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[feed] could not prepare the feed tables', err);
  }
}
