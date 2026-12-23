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
