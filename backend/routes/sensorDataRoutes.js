import express from 'express';
import {
  getAdafruitFeedMapping,
  recordSensorData
} from '../controllers/sensorDataController.js';

const router = express.Router();

// Get Adafruit feed mapping cho device
router.get('/devices/:deviceId/adafruit-feeds', getAdafruitFeedMapping);

// Record sensor data
router.post('/devices/:deviceId/record', recordSensorData);

export default router;