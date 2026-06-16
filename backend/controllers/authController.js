import pool from '../config/database.js';
import jwt from 'jwt-simple';
import bcryptjs from 'bcryptjs';
import dotenv from 'dotenv';
import { logActivity } from '../services/activityLogService.js';

dotenv.config();

export const register = async (req, res) => {
  const { email, user_name, password, user_type = 'operator' } = req.body;

  if (!email || !user_name || !password) {
    return res.status(400).json({ error: 'Missing fields' });
  }

  try {
    const conn = await pool.getConnection();
    
    // Kiểm tra email đã tồn tại chưa
    const [existing] = await conn.query('SELECT * FROM user WHERE email = ?', [email]);
    if (existing.length > 0) {
      conn.release();
      return res.status(400).json({ error: 'Email already exists' });
    }

    // Hash password
    const hashedPassword = await bcryptjs.hash(password, 10);

    // Thêm user vào database
    const [result] = await conn.query(
      'INSERT INTO user (email, user_name, password_hash, user_type) VALUES (?, ?, ?, ?)',
      [email, user_name, hashedPassword, user_type]
    );

    conn.release();
    await logActivity({
      req,
      userId: result.insertId,
      userName: user_name,
      userRole: user_type,
      category: 'user',
      actionKey: 'register',
      entityType: 'user',
      entityId: result.insertId,
      entityName: user_name,
      description: `Tao tai khoan moi cho ${user_name}`,
      metadata: { email, user_type },
    });
    res.status(201).json({ message: 'User registered successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

export const login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  try {
    const conn = await pool.getConnection();
    
    const [users] = await conn.query('SELECT * FROM user WHERE email = ?', [email]);
    
    if (users.length === 0) {
      conn.release();
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = users[0];
    const passwordMatch = await bcryptjs.compare(password, user.password_hash);

    if (!passwordMatch) {
      conn.release();
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Update last_login_at
    await conn.query('UPDATE user SET last_login_at = NOW() WHERE user_id = ?', [user.user_id]);

    // Tạo JWT token
    const token = jwt.encode(
      { user_id: user.user_id, email: user.email, user_type: user.user_type, user_name: user.user_name },
      process.env.JWT_SECRET
    );

    conn.release();
    
    await logActivity({
      req,
      userId: user.user_id,
      userName: user.user_name,
      userRole: user.user_type,
      category: 'auth',
      actionKey: 'login',
      entityType: 'user',
      entityId: user.user_id,
      entityName: user.user_name,
      description: `Dang nhap he thong`,
      metadata: { email: user.email },
    });

    // Set HTTP-only cookie for persistent login
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Lax',
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });

    res.status(200).json({ 
      message: 'Login successful',
      token, 
      user:  {
        user_id: user.user_id, 
        email: user.email, 
        user_name: user.user_name,
        user_type: user.user_type
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

export const logout = async (req, res) => {
  await logActivity({
    req,
    category: 'auth',
    actionKey: 'logout',
    entityType: 'user',
    entityId: req.user?.user_id || null,
    entityName: req.user?.user_name || req.user?.email || 'Unknown user',
    description: 'Dang xuat he thong',
  });
  res.clearCookie('auth_token');
  res.status(200).json({ message: 'Logout successful' });
};

export const verify = (req, res) => {
  // Middleware already verified token and attached user
  res.status(200).json({ 
    message: 'Token valid',
    user: req.user,
    token: req.authToken || null,
  });
};
