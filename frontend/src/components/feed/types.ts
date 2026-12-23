export interface FeedMedia { kind: 'image' | 'video'; url: string; posterUrl: string | null; width: number | null; height: number | null }
export interface FeedStore { id: string; name: string; slug: string; logoUrl: string | null; phone: string | null; city: string; isVerified: boolean }
export interface FeedPost {
  id: string;
  kind: 'post' | 'story';
  caption: string | null;
  created_at: string;
  mine: boolean;
  liked: boolean;
  seen: boolean;
  following: boolean;
  likes: number;
  comments: number;
  views?: number;
  shares?: number;
  reposts?: number;
  reposted?: boolean;
  repostedBy?: string | null;
  store: FeedStore;
  media: FeedMedia[];
  product: { id: string; name: string; priceUgx: number; inStock: boolean } | null;
}
export interface StoryShop { store: FeedStore; mine: boolean; following: boolean; items: FeedPost[] }
export interface FeedComment { id: string; body: string; created_at: string; mine: boolean; removable: boolean; is_shop: boolean; author: string; avatar: string | null; likes?: number; liked?: boolean }
