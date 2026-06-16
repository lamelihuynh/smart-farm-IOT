import express from 'express';
import { 
  getAlerts,
  getAlertById,
  acknowledgeAlert,
  markAlertAsResolved,
  deleteAlert,
  assignAlertToUsers
} from '../controllers/alertController.js';
import { verifyToken, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

// Read access for authenticated users (filtered by their assigned alerts)
router.get('/', verifyToken, getAlerts);
router.get('/:id', verifyToken, getAlertById);

// Write access varies
router.post('/:id/acknowledge', verifyToken, acknowledgeAlert);
router.post('/:id/resolve', verifyToken, markAlertAsResolved);
router.delete('/:id', verifyToken, deleteAlert);

// Admin-only operations
router.post('/:id/assign', verifyToken, requireAdmin, assignAlertToUsers);

export default router;
