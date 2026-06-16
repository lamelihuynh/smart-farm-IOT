/**
 * Device Configuration Routes
 */

import express from 'express';
import {
  // Sensor config
  getSensorConfig,
  updateSensorReadInterval,
  createChannelAssignment,
  deleteChannelAssignment,
  getAvailableChannels,
  // Control config
  getControlConfig,
  updateControlConfig
} from '../controllers/deviceConfigController.js';

const router = express.Router();

// Apply auth middleware to all routes

// ============================================================
// SENSOR CONFIGURATION
// ============================================================

// GET sensor configuration (read interval + channel assignments)
router.get('/devices/:deviceId/sensor-config', getSensorConfig);

// UPDATE sensor read interval
router.patch('/devices/:deviceId/sensor-config/read-interval', updateSensorReadInterval);

// GET available channels (not yet assigned)
router.get('/devices/:deviceId/available-channels', getAvailableChannels);

// CREATE channel assignment
router.post('/devices/:deviceId/channel-assignments', createChannelAssignment);

// DELETE channel assignment
router.delete('/devices/:deviceId/channel-assignments/:channelNumber', deleteChannelAssignment);

// ============================================================
// CONTROL CONFIGURATION
// ============================================================

// GET control device configuration
router.get('/devices/:deviceId/control-config', getControlConfig);

// UPDATE control device configuration
router.patch('/devices/:deviceId/control-config', updateControlConfig);

export default router;
