import { Router } from 'express';
import * as safety from '../controllers/safety.controller';
import { requireAuth } from '../middleware/auth';
import { limits } from '../middleware/rateLimit';
import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

router.use(requireAuth);
router.post('/blocks', limits.write, asyncHandler(safety.block));
router.delete('/blocks/:orderId', limits.write, asyncHandler(safety.unblock));
router.post('/reports', limits.write, asyncHandler(safety.report));

export default router;
