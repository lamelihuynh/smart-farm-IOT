let commandSchemaCache = null;

const loadColumns = async (conn, tableName) => {
  const [rows] = await conn.query(
    `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
    `,
    [tableName]
  );

  return rows.map((row) => row.COLUMN_NAME);
};

export const getCommandSchemaCompat = async (conn) => {
  if (commandSchemaCache) {
    return commandSchemaCache;
  }

  const [deviceTypeCommandColumns, actionControlColumns] = await Promise.all([
    loadColumns(conn, 'device_type_command'),
    loadColumns(conn, 'action_control'),
  ]);

  const deviceTypeCommandIdColumn = deviceTypeCommandColumns.includes('device_type_command_id')
    ? 'device_type_command_id'
    : deviceTypeCommandColumns.includes('command_id')
      ? 'command_id'
      : null;

  const actionControlCommandColumn = actionControlColumns.includes('device_type_command_id')
    ? 'device_type_command_id'
    : actionControlColumns.includes('command_id')
      ? 'command_id'
      : null;

  if (!deviceTypeCommandIdColumn) {
    throw new Error('Could not determine primary key column for device_type_command');
  }

  if (!actionControlCommandColumn) {
    throw new Error('Could not determine command foreign key column for action_control');
  }

  commandSchemaCache = {
    deviceTypeCommandIdColumn,
    actionControlCommandColumn,
  };

  return commandSchemaCache;
};
