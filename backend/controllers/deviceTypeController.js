import pool from '../config/database.js';

export const getDeviceTypes = async (req, res) => {
  try {
    const { category, limit = 50, offset = 0 } = req.query;
    
    let query = 'SELECT * FROM device_type';
    const params = [];
    
    if (category) {
      query += ' WHERE category = ?';
      params.push(category);
    }
    
    query += ' LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));
    
    const [types] = await pool.query(query, params);
    
    res.json(types);
  } catch (error) {
    console.error('Error fetching device types:', error);
    res.status(500).json({ error: 'Failed to fetch device types' });
  }
};

export const getDeviceTypeById = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Get device type
    const [type] = await pool.query(
      'SELECT * FROM device_type WHERE device_type_id = ?',
      [id]
    );
    
    if (type.length === 0) {
      return res.status(404).json({ error: 'Device type not found' });
    }
    
    // Get associated sensor metrics
    const [metrics] = await pool.query(
      'SELECT * FROM sensor_metric WHERE device_type_id = ?',
      [id]
    );
    
    // Get associated commands (if category is control)
    let commands = [];
    if (type[0].category === 'control') {
      const [cmds] = await pool.query(
        'SELECT * FROM device_type_command WHERE device_type_id = ?',
        [id]
      );
      commands = cmds;
    }
    
    res.json({
      ...type[0],
      sensor_metrics: metrics,
      commands: commands
    });
  } catch (error) {
    console.error('Error fetching device type:', error);
    res.status(500).json({ error: 'Failed to fetch device type' });
  }
};

export const createDeviceType = async (req, res) => {
  try {
    const { name, code, category, protocol, description } = req.body;
    
    // Validate input
    if (!name || !code || !category) {
      return res.status(400).json({ error: 'name, code, and category are required' });
    }
    
    if (!['sensor', 'control'].includes(category)) {
      return res.status(400).json({ error: 'category must be sensor or control' });
    }
    
    await pool.query(
      'INSERT INTO device_type (name, code, category, protocol, description) VALUES (?, ?, ?, ?, ?)',
      [name, code, category, protocol || 'MQTT', description || null]
    );
    
    res.status(201).json({ message: 'Device type created successfully' });
  } catch (error) {
    console.error('Error creating device type:', error);
    res.status(500).json({ error: 'Failed to create device type' });
  }
};

export const updateDeviceType = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, code, category, protocol, description } = req.body;
    
    // Check if device type exists
    const [type] = await pool.query(
      'SELECT * FROM device_type WHERE device_type_id = ?',
      [id]
    );
    
    if (type.length === 0) {
      return res.status(404).json({ error: 'Device type not found' });
    }
    
    // Update
    const updates = [];
    const params = [];
    
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (code !== undefined) {
      updates.push('code = ?');
      params.push(code);
    }
    if (category !== undefined) {
      if (!['sensor', 'control'].includes(category)) {
        return res.status(400).json({ error: 'category must be sensor or control' });
      }
      updates.push('category = ?');
      params.push(category);
    }
    if (protocol !== undefined) {
      updates.push('protocol = ?');
      params.push(protocol);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description);
    }
    
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No updates provided' });
    }
    
    params.push(id);
    await pool.query(
      `UPDATE device_type SET ${updates.join(', ')} WHERE device_type_id = ?`,
      params
    );
    
    res.json({ message: 'Device type updated successfully' });
  } catch (error) {
    console.error('Error updating device type:', error);
    res.status(500).json({ error: 'Failed to update device type' });
  }
};

export const deleteDeviceType = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if device type exists
    const [type] = await pool.query(
      'SELECT * FROM device_type WHERE device_type_id = ?',
      [id]
    );
    
    if (type.length === 0) {
      return res.status(404).json({ error: 'Device type not found' });
    }
    
    // Check if device type is in use
    const [devices] = await pool.query(
      'SELECT COUNT(*) as count FROM device WHERE device_type_id = ?',
      [id]
    );
    
    if (devices[0].count > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete device type that is in use by devices' 
      });
    }
    
    // Delete sensor metrics and commands first
    await pool.query('DELETE FROM sensor_metric WHERE device_type_id = ?', [id]);
    await pool.query('DELETE FROM device_type_command WHERE device_type_id = ?', [id]);
    
    // Delete device type
    await pool.query('DELETE FROM device_type WHERE device_type_id = ?', [id]);
    
    res.json({ message: 'Device type deleted successfully' });
  } catch (error) {
    console.error('Error deleting device type:', error);
    res.status(500).json({ error: 'Failed to delete device type' });
  }
};
