import express from 'express';
import { 
  getActions,
  getActionById,
  createAction,
  updateAction,
  deleteAction
} from '../controllers/actionController.js';
import { verifyToken, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();


// Read access for all authenticated users
router.get('/', verifyToken, getActions);
router.get('/:id', verifyToken, getActionById);

// Write access for admin only
router.post('/', verifyToken, requireAdmin, createAction);
router.put('/:id', verifyToken, requireAdmin, updateAction);
router.delete('/:id', verifyToken, requireAdmin, deleteAction);

export default router;
