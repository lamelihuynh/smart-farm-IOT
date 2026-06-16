import express from 'express';
import { verifyToken } from '../middleware/authMiddleware.js';
import { exportReport, getReportSummary } from '../controllers/reportController.js';

const router = express.Router();

router.get('/summary', verifyToken, getReportSummary);
router.get('/export', verifyToken, exportReport);

export default router;
