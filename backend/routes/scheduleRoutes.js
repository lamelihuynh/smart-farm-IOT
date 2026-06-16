import express from 'express';
import { 
  getSchedules,
  getScheduleById,
  createSchedule,
  updateSchedule,
  deleteSchedule
} from '../controllers/scheduleController.js';
import { verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// All schedule operations require authentication
router.get('/', verifyToken, getSchedules);
router.get('/:id', verifyToken, getScheduleById);
router.post('/', verifyToken, createSchedule);
router.put('/:id', verifyToken, updateSchedule);
router.delete('/:id', verifyToken, deleteSchedule);

export default router;
