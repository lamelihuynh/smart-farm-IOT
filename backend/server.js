import express from 'express'; 
import cors from 'cors'; 
import dotenv from 'dotenv'; 
import bodyParser from 'body-parser'; 
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import authRoutes from './routes/authRoutes.js';
import zoneRoutes from './routes/zoneRoutes.js'; 
import deviceRoutes from './routes/deviceRoutes.js'; 
import deviceConfigRoutes from './routes/deviceConfigRoutes.js';
import plantTypeRoutes from './routes/plantTypeRoutes.js'; 
import permissionRoutes from './routes/permissionRoutes.js';
import deviceTypeRoutes from './routes/deviceTypeRoutes.js';
import sensorMetricRoutes from './routes/sensorMetricRoutes.js';
import deviceTypeCommandRoutes from './routes/deviceTypeCommandRoutes.js';
import thresholdRoutes from './routes/thresholdRoutes.js';
import scheduleRoutes from './routes/scheduleRoutes.js';
import actionRoutes from './routes/actionRoutes.js';
import alertRoutes from './routes/alertRoutes.js';
import sensorDataRoutes from './routes/sensorDataRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import activityLogRoutes from './routes/activityLogRoutes.js';
import { startScheduleWorker, stopScheduleWorker } from './services/scheduleRunnerService.js';
import { ensureActivityLogSchema } from './services/activityLogService.js';
import { ensureChannelAssignmentSchema } from './services/channelAssignmentSchemaService.js';

dotenv.config(); 

const app = express(); 
const PORT = process.env.PORT || 5002;
app.use(morgan('dev'));

app.use(cors({
    origin: 'http://localhost:5173', 
    credentials: true
})); 

app.use(bodyParser.json());
app.use(cookieParser());

app.use((req, res, next) => {
    if (req.originalUrl.includes('/api/zones') && req.method === 'POST') {
        console.log('\n--- 🚀 [CỜ BÁO] CÓ REQUEST MỚI ĐẾN SERVER ---');
        console.log('1. Endpoint:', req.originalUrl);
        console.log('2. Dữ liệu (Body):', req.body);
        console.log('3. Token (Headers):', req.headers.authorization ? 'Có Token' : 'KHÔNG CÓ TOKEN!');
        console.log('4. Token (Headers):', req.headers.authorization );

    }
    next(); // Phải có next() để nó đi tiếp vào các route bên dưới
});


app.use('/api/auth', authRoutes); 
app.use('/api/zones', zoneRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/device-config', deviceConfigRoutes);
app.use('/api/plant-types', plantTypeRoutes);
app.use('/api/permissions', permissionRoutes);
app.use('/api/device-types', deviceTypeRoutes);
app.use('/api/sensor-metrics', sensorMetricRoutes);
app.use('/api/device-type-commands', deviceTypeCommandRoutes);
app.use('/api/thresholds', thresholdRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/actions', actionRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/sensor-data', sensorDataRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/activity-logs', activityLogRoutes);

Promise.all([
  ensureActivityLogSchema(),
  ensureChannelAssignmentSchema(),
])
  .catch((error) => {
    console.error('[schema] Failed to ensure startup schema:', error.message);
  })
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`🚀 Server running on http://localhost:${PORT}`);
      startScheduleWorker();
    });
  });

const shutdownScheduleWorker = () => {
  stopScheduleWorker();
};

process.on('SIGINT', shutdownScheduleWorker);
process.on('SIGTERM', shutdownScheduleWorker);
