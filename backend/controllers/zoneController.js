import pool from '../config/database.js';
import { logActivity } from '../services/activityLogService.js';

const zoneSelectSql = `
  SELECT z.*, 
         p.name as plant_name, 
         p.min_temp, p.max_temp, 
         p.min_humidity as min_humid, p.max_humidity as max_humid, 
         p.min_soil, p.max_soil, 
         p.min_light, p.max_light 
  FROM zone z
  LEFT JOIN plant_type p ON z.plant_type_id = p.plant_type_id
`;

// GET all zones (permission-based access)
export const getZones = async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const user_type = req.user.user_type;
    const { limit = 50, offset = 0 } = req.query;

    let query = zoneSelectSql;
    let params = [];

    // Permission filtering: admins see all zones, operators see only assigned zones
    if (user_type === 'operator') {
      query = `
        SELECT DISTINCT z.*, 
               p.name as plant_name, 
               p.min_temp, p.max_temp, 
               p.min_humidity as min_humid, p.max_humidity as max_humid, 
               p.min_soil, p.max_soil, 
               p.min_light, p.max_light 
        FROM zone z
        LEFT JOIN plant_type p ON z.plant_type_id = p.plant_type_id
        LEFT JOIN zone_permission zp ON z.zone_id = zp.zone_id
        WHERE z.created_by = ? OR zp.user_id = ?
      `;
      params = [user_id, user_id];
    } else if (user_type === 'viewer') {
      // Viewers can see all zones but read-only (can't modify)
      // Query already set
    }

    query += ` LIMIT ? OFFSET ?`;
    params.push(parseInt(limit), parseInt(offset));

    const [zones] = await pool.query(query, params);
    res.status(200).json(zones);
  } catch (error) {
    console.error('Error fetching zones:', error);
    res.status(500).json({ error: 'Failed to fetch zones' });
  }
};

// GET single zone by ID with permission check
export const getZoneById = async (req, res) => {
  try {
    const { zoneId } = req.params;
    const user_id = req.user.user_id;
    const user_type = req.user.user_type;

    const [zone] = await pool.query(
      `${zoneSelectSql}
      WHERE z.zone_id = ?`,
      [zoneId]
    );

    if (zone.length === 0) {
      return res.status(404).json({ error: 'Zone not found' });
    }

    // Permission check
    if (user_type === 'operator') {
      const [permission] = await pool.query(
        'SELECT * FROM zone_permission WHERE zone_id = ? AND user_id = ?',
        [zoneId, user_id]
      );
      if (zone[0].created_by !== user_id && permission.length === 0) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    res.status(200).json(zone[0]);
  } catch (error) {
    console.error('Error fetching zone:', error);
    res.status(500).json({ error: 'Failed to fetch zone' });
  }
};

// CREATE zone (admin only)
export const createZone = async (req, res) => {
  try {
    const { name, plant_type_id, area:area_size, description } = req.body;
    const user_id = req.user.user_id;

    if (!name || !plant_type_id) {
      return res.status(400).json({ error: 'Missing required fields: zone_name, plant_type_id' });
    }

    const created_at = new Date();

    const [result] = await pool.query(
      `INSERT INTO zone (name, plant_type_id, area_size, description, created_by, created_at) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [name, plant_type_id, area_size, description, user_id, created_at]
    );

    const [newZone] = await pool.query(
      `${zoneSelectSql}
       WHERE z.zone_id = ?`,
      [result.insertId]
    );

    await logActivity({
      req,
      category: 'zone',
      actionKey: 'create',
      entityType: 'zone',
      entityId: result.insertId,
      entityName: newZone[0]?.name || name,
      description: `Tao khu vuc ${newZone[0]?.name || name}`,
      zoneId: result.insertId,
      zoneName: newZone[0]?.name || name,
      metadata: {
        plant_type_id,
        area_size: area_size ?? null,
      },
    });

    res.status(201).json(newZone[0]);
  } catch (error) {
    console.error('Error creating zone:', error);
    res.status(500).json({ error: 'Failed to create zone' });
  }
};

// UPDATE zone (admin or zone creator)
export const updateZone = async (req, res) => {
  try {
    const { zoneId } = req.params;
    const { zone_name, name, plant_type_id, area_size, area, description } = req.body;
    const user_id = req.user.user_id;
    const user_type = req.user.user_type;

    // Get current zone
    const [zone] = await pool.query(
      'SELECT * FROM zone WHERE zone_id = ?',
      [zoneId]
    );

    if (zone.length === 0) {
      return res.status(404).json({ error: 'Zone not found' });
    }

    // Permission check: only admin or creator can update
    if (user_type !== 'admin' && zone[0].created_by !== user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Update zone
    const updateFields = [];
    const updateParams = [];

    if (name !== undefined || zone_name !== undefined) {
      updateFields.push('name = ?');
      updateParams.push(name ?? zone_name);
    }
    if (plant_type_id !== undefined) {
      updateFields.push('plant_type_id = ?');
      updateParams.push(plant_type_id);
    }
    if (area_size !== undefined || area !== undefined) {
      updateFields.push('area_size = ?');
      updateParams.push(area_size ?? area);
    }
    if (description !== undefined) {
      updateFields.push('description = ?');
      updateParams.push(description);
    }

    if (updateFields.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    updateParams.push(zoneId);
    await pool.query(
      `UPDATE zone SET ${updateFields.join(', ')} WHERE zone_id = ?`,
      updateParams
    );

    const [updatedZone] = await pool.query(
      `${zoneSelectSql}
       WHERE z.zone_id = ?`,
      [zoneId]
    );

    await logActivity({
      req,
      category: 'zone',
      actionKey: 'update',
      entityType: 'zone',
      entityId: zoneId,
      entityName: updatedZone[0]?.name || zone[0].name,
      description: `Cap nhat khu vuc ${updatedZone[0]?.name || zone[0].name}`,
      zoneId: Number(zoneId),
      zoneName: updatedZone[0]?.name || zone[0].name,
      metadata: {
        before: {
          name: zone[0].name,
          plant_type_id: zone[0].plant_type_id,
          area_size: zone[0].area_size,
          description: zone[0].description,
        },
        after: {
          name: updatedZone[0]?.name,
          plant_type_id: updatedZone[0]?.plant_type_id,
          area_size: updatedZone[0]?.area_size,
          description: updatedZone[0]?.description,
        },
      },
    });

    res.status(200).json(updatedZone[0]);
  } catch (error) {
    console.error('Error updating zone:', error);
    res.status(500).json({ error: 'Failed to update zone' });
  }
};

// DELETE zone (admin only, with cascade checks)
export const deleteZone = async (req, res) => {
  try {
    const { zoneId } = req.params;
    const user_type = req.user.user_type;

    if (user_type !== 'admin') {
      return res.status(403).json({ error: 'Only admins can delete zones' });
    }

    // Check if zone exists
    const [zone] = await pool.query(
      'SELECT * FROM zone WHERE zone_id = ?',
      [zoneId]
    );

    if (zone.length === 0) {
      return res.status(404).json({ error: 'Zone not found' });
    }

    // Check for devices in this zone
    const [devices] = await pool.query(
      'SELECT COUNT(*) as count FROM device WHERE zone_id = ?',
      [zoneId]
    );

    if (devices[0].count > 0) {
      return res.status(400).json({ 
        error: `Cannot delete zone with ${devices[0].count} devices. Delete devices first.` 
      });
    }

    // Delete zone permissions
    await pool.query(
      'DELETE FROM zone_permission WHERE zone_id = ?',
      [zoneId]
    );

    // Delete zone
    await pool.query(
      'DELETE FROM zone WHERE zone_id = ?',
      [zoneId]
    );

    await logActivity({
      req,
      category: 'zone',
      actionKey: 'delete',
      entityType: 'zone',
      entityId: zoneId,
      entityName: zone[0].name,
      description: `Xoa khu vuc ${zone[0].name}`,
      zoneId: Number(zoneId),
      zoneName: zone[0].name,
    });

    res.status(200).json({ message: 'Zone deleted successfully' });
  } catch (error) {
    console.error('Error deleting zone:', error);
    res.status(500).json({ error: 'Failed to delete zone' });
  }
};
