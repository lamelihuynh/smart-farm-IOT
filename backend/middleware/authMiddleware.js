import jwt from 'jwt-simple';
import dotenv from 'dotenv';

dotenv.config()

export const verifyToken = (req, res, next) => {
  // Try to get token from Authorization header first, then from cookies
  const authHeader = typeof req.headers['authorization'] === 'string'
    ? req.headers['authorization']
    : '';
  let token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : null;
  
  if (!token) {
    token = req.cookies?.auth_token;
  }
  
  if (!token) {
    return res.status(401).json({ error: 'Token required' });
  }

  try {
    const decoded = jwt.decode(token, process.env.JWT_SECRET);
    req.user = decoded;
    req.authToken = token;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

export const requireAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Token required' });
  }
  
  if (req.user.user_type !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  
  next();
};
