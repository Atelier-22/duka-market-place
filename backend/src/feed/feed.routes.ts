import { Router } from 'express';
import multer from 'multer';
import * as feed from './feed.controller';
import { requireAuth, requireRole } from '../middleware/auth';
import { limits, rateLimit } from '../middleware/rateLimit';
import { asyncHandler } from '../middleware/errorHandler';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: feed.MAX_MEDIA_BYTES, files: 1 } });
const router = Router();

router.get('/', asyncHandler(feed.list));
router.get('/stories', asyncHandler(feed.stories));
router.get('/posts/:id', asyncHandler(feed.one));
router.get('/posts/:id/comments', asyncHandler(feed.comments));
router.post('/posts/:id/view', rateLimit('feed-view', { windowMs: 60_000, max: 120 }), rateLimit('feed-view-post', { windowMs: 3_600_000, max: 20, key: (req) => `${req.ip}:${req.params.id}` }), asyncHandler(feed.view));
router.post('/posts/:id/share', rateLimit('feed-share', { windowMs: 60_000, max: 30 }), rateLimit('feed-share-post', { windowMs: 3_600_000, max: 5, key: (req) => `${req.ip}:${req.params.id}` }), asyncHandler(feed.shared));

router.use(requireAuth);
router.get('/reposts', asyncHandler(feed.reposts));
router.post('/media', requireRole('seller'), limits.feedMedia, upload.single('file'), asyncHandler(feed.uploadMedia));
router.post('/posts', requireRole('seller'), limits.write, asyncHandler(feed.create));
router.delete('/posts/:id', limits.write, asyncHandler(feed.remove));
router.put('/posts/:id/like', limits.write, asyncHandler(feed.like));
router.delete('/posts/:id/like', limits.write, asyncHandler(feed.unlike));
router.put('/posts/:id/repost', limits.write, asyncHandler(feed.repost));
router.delete('/posts/:id/repost', limits.write, asyncHandler(feed.unrepost));
router.put('/comments/:id/like', limits.write, asyncHandler(feed.likeComment));
router.delete('/comments/:id/like', limits.write, asyncHandler(feed.unlikeComment));
router.post('/posts/:id/seen', limits.write, asyncHandler(feed.seen));
router.post('/posts/:id/comments', limits.message, asyncHandler(feed.comment));
router.post('/posts/:id/report', limits.write, asyncHandler(feed.report));
router.post('/posts/:id/hide-store', limits.write, asyncHandler(feed.hideStore));
router.delete('/comments/:id', limits.write, asyncHandler(feed.removeComment));

export default router;
