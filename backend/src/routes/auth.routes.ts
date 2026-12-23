import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import * as account from '../controllers/account.controller';
import { requireAuth } from '../middleware/auth';
import { limits } from '../middleware/rateLimit';
import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

router.post('/register', limits.register, asyncHandler(authController.register));
router.post('/login', limits.login, limits.loginByIdentity, asyncHandler(authController.login));
router.post('/refresh', limits.refresh, asyncHandler(authController.refresh));
router.get('/me', requireAuth, asyncHandler(authController.me));
router.post('/switch-role', requireAuth, asyncHandler(authController.switchRole));
router.post('/switch-account', requireAuth, asyncHandler(authController.switchAccount));

router.get('/options', asyncHandler(account.options));
router.post('/reset/code', limits.codeSend, asyncHandler(account.sendResetCode));
router.post('/reset', limits.codeTry, asyncHandler(account.resetPassword));
router.post('/phone/code', requireAuth, limits.codeSend, limits.codePassword, asyncHandler(account.sendPhoneCode));
router.post('/phone/confirm', requireAuth, limits.codeTry, asyncHandler(account.confirmPhone));
router.get('/sessions', requireAuth, asyncHandler(account.sessions));
router.post('/sessions/end-all', requireAuth, limits.write, asyncHandler(account.endAllSessions));
router.delete('/sessions/:id', requireAuth, limits.write, asyncHandler(account.endSession));
router.post('/logout', requireAuth, asyncHandler(account.logout));
router.get('/join', requireAuth, asyncHandler(account.others));
router.post('/join/code', requireAuth, limits.codeSend, asyncHandler(account.sendJoinCode));
router.post('/join', requireAuth, limits.codeTry, asyncHandler(account.join));

export default router;
