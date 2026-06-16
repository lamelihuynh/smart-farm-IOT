import express from 'express';
import { 
  getDeviceTypes, 
  getDeviceTypeById, 
  createDeviceType, 
  updateDeviceType, 
  deleteDeviceType 
} from '../controllers/deviceTypeController.js';
import { verifyToken, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

// Public read access
router.get('/', verifyToken, getDeviceTypes);
router.get('/:id', verifyToken, getDeviceTypeById);

// Admin-only write access
router.post('/', verifyToken, requireAdmin, createDeviceType);
router.put('/:id', verifyToken, requireAdmin, updateDeviceType);
router.delete('/:id', verifyToken, requireAdmin, deleteDeviceType);

export default router;
