import express from 'express';
import { 
  getThresholds,
  getThresholdById,
  createThreshold,
  updateThreshold,
  deleteThreshold
} from '../controllers/thresholdController.js';
import { verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// All threshold operations require authentication
// Operators see only their zones, admins see all
router.get('/', verifyToken, getThresholds);
router.get('/:id', verifyToken, getThresholdById);
router.post('/', verifyToken, createThreshold);
router.put('/:id', verifyToken, updateThreshold);
router.delete('/:id', verifyToken, deleteThreshold);

export default router;
