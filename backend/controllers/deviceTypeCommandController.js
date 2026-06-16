import pool from '../config/database.js';
import { getCommandSchemaCompat } from '../services/schemaCompatService.js';

const normalizeCommandRow = (row) => ({
  ...row,
  device_type_command_id: row.device_type_command_id ?? row.command_id,
});

export const getDeviceTypeCommands = async (req, res) => {
  let conn;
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
    
    conn = await pool.getConnection();
    const { deviceTypeCommandIdColumn } = await getCommandSchemaCompat(conn);
    const [commands] = await conn.query(
      `SELECT *, ${deviceTypeCommandIdColumn} AS device_type_command_id FROM device_type_command WHERE device_type_id = ? LIMIT ? OFFSET ?`,
      [device_type_id, parseInt(limit), parseInt(offset)]
    );
    conn.release();
    
    res.json(commands.map(normalizeCommandRow));
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching device type commands:', error);
    res.status(500).json({ error: 'Failed to fetch device type commands' });
  }
};

export const getDeviceTypeCommandById = async (req, res) => {
  let conn;
  try {
    const { id } = req.params;
    conn = await pool.getConnection();
    const { deviceTypeCommandIdColumn } = await getCommandSchemaCompat(conn);
    
    const [command] = await conn.query(
      `SELECT *, ${deviceTypeCommandIdColumn} AS device_type_command_id FROM device_type_command WHERE ${deviceTypeCommandIdColumn} = ?`,
      [id]
    );
    
    if (command.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Device type command not found' });
    }
    
    conn.release();
    res.json(normalizeCommandRow(command[0]));
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching device type command:', error);
    res.status(500).json({ error: 'Failed to fetch device type command' });
  }
};

export const createDeviceTypeCommand = async (req, res) => {
  try {
    const { device_type_id, command_key, display_name, payload_on, payload_off, payload_template } = req.body;
    
    // Validate input
    if (!device_type_id || !command_key) {
      return res.status(400).json({ 
        error: 'device_type_id and command_key are required' 
      });
    }
    
    // Verify device_type_id exists and is a control type
    const [type] = await pool.query(
      'SELECT * FROM device_type WHERE device_type_id = ? AND category = "control"',
      [device_type_id]
    );
    
    if (type.length === 0) {
      return res.status(404).json({ error: 'Control device type not found' });
    }
    
    await pool.query(
      `INSERT INTO device_type_command 
       (device_type_id, command_key, display_name, payload_on, payload_off, payload_template) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [device_type_id, command_key, display_name || command_key, payload_on || null, payload_off || null, payload_template || null]
    );
    
    res.status(201).json({ message: 'Device type command created successfully' });
  } catch (error) {
    console.error('Error creating device type command:', error);
    res.status(500).json({ error: 'Failed to create device type command' });
  }
};

export const updateDeviceTypeCommand = async (req, res) => {
  let conn;
  try {
    const { id } = req.params;
    const { command_key, display_name, payload_on, payload_off, payload_template } = req.body;
    conn = await pool.getConnection();
    const { deviceTypeCommandIdColumn } = await getCommandSchemaCompat(conn);
    
    // Check if device type command exists
    const [command] = await conn.query(
      `SELECT * FROM device_type_command WHERE ${deviceTypeCommandIdColumn} = ?`,
      [id]
    );
    
    if (command.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Device type command not found' });
    }
    
    const updates = [];
    const params = [];
    
    if (command_key !== undefined) {
      updates.push('command_key = ?');
      params.push(command_key);
    }
    if (display_name !== undefined) {
      updates.push('display_name = ?');
      params.push(display_name);
    }
    if (payload_on !== undefined) {
      updates.push('payload_on = ?');
      params.push(payload_on);
    }
    if (payload_off !== undefined) {
      updates.push('payload_off = ?');
      params.push(payload_off);
    }
    if (payload_template !== undefined) {
      updates.push('payload_template = ?');
      params.push(payload_template);
    }
    
    if (updates.length === 0) {
      conn.release();
      return res.status(400).json({ error: 'No updates provided' });
    }
    
    params.push(id);
    await conn.query(
      `UPDATE device_type_command SET ${updates.join(', ')} WHERE ${deviceTypeCommandIdColumn} = ?`,
      params
    );
    
    conn.release();
    res.json({ message: 'Device type command updated successfully' });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error updating device type command:', error);
    res.status(500).json({ error: 'Failed to update device type command' });
  }
};

export const deleteDeviceTypeCommand = async (req, res) => {
  let conn;
  try {
    const { id } = req.params;
    conn = await pool.getConnection();
    const { deviceTypeCommandIdColumn, actionControlCommandColumn } = await getCommandSchemaCompat(conn);
    
    // Check if device type command exists
    const [command] = await conn.query(
      `SELECT * FROM device_type_command WHERE ${deviceTypeCommandIdColumn} = ?`,
      [id]
    );
    
    if (command.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Device type command not found' });
    }
    
    const [actions] = await conn.query(
      `SELECT COUNT(*) as count FROM action_control WHERE ${actionControlCommandColumn} = ?`,
      [id]
    );
    
    if (actions[0].count > 0) {
      conn.release();
      return res.status(400).json({ 
        error: 'Cannot delete device type command that is in use by actions' 
      });
    }
    
    await conn.query(`DELETE FROM device_type_command WHERE ${deviceTypeCommandIdColumn} = ?`, [id]);
    
    conn.release();
    res.json({ message: 'Device type command deleted successfully' });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error deleting device type command:', error);
    res.status(500).json({ error: 'Failed to delete device type command' });
  }
};
