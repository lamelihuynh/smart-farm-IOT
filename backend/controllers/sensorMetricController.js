import pool from '../config/database.js';

export const getSensorMetrics = async (req, res) => {
  try {
    const { device_type_id, limit = 50, offset = 0 } = req.query;
    
    if (!device_type_id) {
      return res.status(400).json({ error: 'device_type_id is required' });
    }
    
    // Verify device_type_id exists
    const [type] = await pool.query(
      'SELECT * FROM device_type WHERE device_type_id = ?',
      [device_type_id]
    );
    
    if (type.length === 0) {
      return res.status(404).json({ error: 'Device type not found' });
    }
    
    const [metrics] = await pool.query(
      'SELECT * FROM sensor_metric WHERE device_type_id = ? LIMIT ? OFFSET ?',
      [device_type_id, parseInt(limit), parseInt(offset)]
    );
    
    res.json(metrics);
  } catch (error) {
    console.error('Error fetching sensor metrics:', error);
    res.status(500).json({ error: 'Failed to fetch sensor metrics' });
  }
};

export const getSensorMetricById = async (req, res) => {
  try {
    const { id } = req.params;
    
    const [metric] = await pool.query(
      'SELECT * FROM sensor_metric WHERE sensor_metric_id = ?',
      [id]
    );
    
    if (metric.length === 0) {
      return res.status(404).json({ error: 'Sensor metric not found' });
    }
    
    res.json(metric[0]);
  } catch (error) {
    console.error('Error fetching sensor metric:', error);
    res.status(500).json({ error: 'Failed to fetch sensor metric' });
  }
};

export const createSensorMetric = async (req, res) => {
  try {
    const { device_type_id, metric_key, display_name, unit, min_value, max_value } = req.body;
    
    // Validate input
    if (!device_type_id || !metric_key || !display_name) {
      return res.status(400).json({ 
        error: 'device_type_id, metric_key, and display_name are required' 
      });
    }
    
    // Verify device_type_id exists
    const [type] = await pool.query(
      'SELECT * FROM device_type WHERE device_type_id = ?',
      [device_type_id]
    );
    
    if (type.length === 0) {
      return res.status(404).json({ error: 'Device type not found' });
    }
    
    await pool.query(
      `INSERT INTO sensor_metric 
       (device_type_id, metric_key, display_name, unit, min_value, max_value) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [device_type_id, metric_key, display_name, unit || null, min_value || null, max_value || null]
    );
    
    res.status(201).json({ message: 'Sensor metric created successfully' });
  } catch (error) {
    console.error('Error creating sensor metric:', error);
    res.status(500).json({ error: 'Failed to create sensor metric' });
  }
};

export const updateSensorMetric = async (req, res) => {
  try {
    const { id } = req.params;
    const { metric_key, display_name, unit, min_value, max_value } = req.body;
    
    // Check if sensor metric exists
    const [metric] = await pool.query(
      'SELECT * FROM sensor_metric WHERE sensor_metric_id = ?',
      [id]
    );
    
    if (metric.length === 0) {
      return res.status(404).json({ error: 'Sensor metric not found' });
    }
    
    const updates = [];
    const params = [];
    
    if (metric_key !== undefined) {
      updates.push('metric_key = ?');
      params.push(metric_key);
    }
    if (display_name !== undefined) {
      updates.push('display_name = ?');
      params.push(display_name);
    }
    if (unit !== undefined) {
      updates.push('unit = ?');
      params.push(unit);
    }
    if (min_value !== undefined) {
      updates.push('min_value = ?');
      params.push(min_value);
    }
    if (max_value !== undefined) {
      updates.push('max_value = ?');
      params.push(max_value);
    }
    
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No updates provided' });
    }
    
    params.push(id);
    await pool.query(
      `UPDATE sensor_metric SET ${updates.join(', ')} WHERE sensor_metric_id = ?`,
      params
    );
    
    res.json({ message: 'Sensor metric updated successfully' });
  } catch (error) {
    console.error('Error updating sensor metric:', error);
    res.status(500).json({ error: 'Failed to update sensor metric' });
  }
};

export const deleteSensorMetric = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if sensor metric exists
    const [metric] = await pool.query(
      'SELECT * FROM sensor_metric WHERE sensor_metric_id = ?',
      [id]
    );
    
    if (metric.length === 0) {
      return res.status(404).json({ error: 'Sensor metric not found' });
    }
    
    // Check if in use by threshold rules
    const [thresholds] = await pool.query(
      'SELECT COUNT(*) as count FROM threshold_rule WHERE sensor_metric_id = ?',
      [id]
    );
    
    if (thresholds[0].count > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete sensor metric that is in use by threshold rules' 
      });
    }
    
    await pool.query('DELETE FROM sensor_metric WHERE sensor_metric_id = ?', [id]);
    
    res.json({ message: 'Sensor metric deleted successfully' });
  } catch (error) {
    console.error('Error deleting sensor metric:', error);
    res.status(500).json({ error: 'Failed to delete sensor metric' });
  }
};
