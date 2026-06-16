import express from 'express';
import { 
  getDeviceTypeCommands, 
  getDeviceTypeCommandById, 
  createDeviceTypeCommand, 
  updateDeviceTypeCommand, 
  deleteDeviceTypeCommand 
} from '../controllers/deviceTypeCommandController.js';
import { verifyToken, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

// Public read access
router.get('/', verifyToken, getDeviceTypeCommands);
router.get('/:id', verifyToken, getDeviceTypeCommandById);

// Admin-only write access
router.post('/', verifyToken, requireAdmin, createDeviceTypeCommand);
router.put('/:id', verifyToken, requireAdmin, updateDeviceTypeCommand);
router.delete('/:id', verifyToken, requireAdmin, deleteDeviceTypeCommand);

export default router;
