import express from 'express';
import { 
  getSensorMetrics, 
  getSensorMetricById, 
  createSensorMetric, 
  updateSensorMetric, 
  deleteSensorMetric 
} from '../controllers/sensorMetricController.js';
import { verifyToken, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

// Public read access
router.get('/', verifyToken, getSensorMetrics);
router.get('/:id', verifyToken, getSensorMetricById);

// Admin-only write access
router.post('/', verifyToken, requireAdmin, createSensorMetric);
router.put('/:id', verifyToken, requireAdmin, updateSensorMetric);
router.delete('/:id', verifyToken, requireAdmin, deleteSensorMetric);

export default router;
