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
