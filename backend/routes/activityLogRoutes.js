import express from 'express';
import { getActivityLogs } from '../controllers/activityLogController.js';
import { verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', verifyToken, getActivityLogs);

export default router;
