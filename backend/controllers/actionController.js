import pool from '../config/database.js';

export const getActions = async (req, res) => {
  try {
    const { action_type, limit = 50, offset = 0 } = req.query;
    
    let query = 'SELECT * FROM action';
    const params = [];
    
    if (action_type) {
      query += ' WHERE action_type = ?';
      params.push(action_type);
    }
    
    query += ' LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));
    
    const [actions] = await pool.query(query, params);
    
    res.json(actions);
  } catch (error) {
    console.error('Error fetching actions:', error);
    res.status(500).json({ error: 'Failed to fetch actions' });
  }
};

export const getActionById = async (req, res) => {
  try {
    const { id } = req.params;
    
    const [action] = await pool.query(
      'SELECT * FROM action WHERE action_id = ?',
      [id]
    );
    
    if (action.length === 0) {
      return res.status(404).json({ error: 'Action not found' });
    }
    
    res.json(action[0]);
  } catch (error) {
    console.error('Error fetching action:', error);
    res.status(500).json({ error: 'Failed to fetch action' });
  }
};

export const createAction = async (req, res) => {
  try {
    const { action_name, action_type, action_config } = req.body;
    
    // Validate input
    if (!action_name || !action_type) {
      return res.status(400).json({ 
        error: 'action_name and action_type are required' 
      });
    }
    
    // action_type must be one of: toggle, set_value, notify, execute_schedule
    if (!['toggle', 'set_value', 'notify', 'execute_schedule'].includes(action_type)) {
      return res.status(400).json({ 
        error: 'action_type must be one of: toggle, set_value, notify, execute_schedule' 
      });
    }
    
    const configJson = action_config ? JSON.stringify(action_config) : null;
    
    const result = await pool.query(
      `INSERT INTO action (action_name, action_type, action_config)
       VALUES (?, ?, ?)`,
      [action_name, action_type, configJson]
    );
    
    res.status(201).json({ 
      message: 'Action created successfully',
      action_id: result[0].insertId
    });
  } catch (error) {
    console.error('Error creating action:', error);
    res.status(500).json({ error: 'Failed to create action' });
  }
};

export const updateAction = async (req, res) => {
  try {
    const { id } = req.params;
    const { action_name, action_type, action_config } = req.body;
    
    // Check if action exists
    const [action] = await pool.query(
      'SELECT * FROM action WHERE action_id = ?',
      [id]
    );
    
    if (action.length === 0) {
      return res.status(404).json({ error: 'Action not found' });
    }
    
    const updates = [];
    const params = [];
    
    if (action_name !== undefined) {
      updates.push('action_name = ?');
      params.push(action_name);
    }
    if (action_type !== undefined) {
      if (!['toggle', 'set_value', 'notify', 'execute_schedule'].includes(action_type)) {
        return res.status(400).json({ 
          error: 'action_type must be one of: toggle, set_value, notify, execute_schedule' 
        });
      }
      updates.push('action_type = ?');
      params.push(action_type);
    }
    if (action_config !== undefined) {
      const configJson = action_config ? JSON.stringify(action_config) : null;
      updates.push('action_config = ?');
      params.push(configJson);
    }
    
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No updates provided' });
    }
    
    params.push(id);
    await pool.query(
      `UPDATE action SET ${updates.join(', ')} WHERE action_id = ?`,
      params
    );
    
    res.json({ message: 'Action updated successfully' });
  } catch (error) {
    console.error('Error updating action:', error);
    res.status(500).json({ error: 'Failed to update action' });
  }
};

export const deleteAction = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if action exists
    const [action] = await pool.query(
      'SELECT * FROM action WHERE action_id = ?',
      [id]
    );
    
    if (action.length === 0) {
      return res.status(404).json({ error: 'Action not found' });
    }
    
    // Check if in use by threshold_action or schedule
    const [thresholdActions] = await pool.query(
      'SELECT COUNT(*) as count FROM threshold_action WHERE action_id = ?',
      [id]
    );
    
    const [scheduleActions] = await pool.query(
      'SELECT COUNT(*) as count FROM schedule WHERE action_id = ?',
      [id]
    );
    
    if (thresholdActions[0].count > 0 || scheduleActions[0].count > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete action that is in use' 
      });
    }
    
    await pool.query('DELETE FROM action WHERE action_id = ?', [id]);
    
    res.json({ message: 'Action deleted successfully' });
  } catch (error) {
    console.error('Error deleting action:', error);
    res.status(500).json({ error: 'Failed to delete action' });
  }
};
