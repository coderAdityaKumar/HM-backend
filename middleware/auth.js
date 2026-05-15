// backend/middleware/auth.js
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;

// Middleware to verify JWT and attach user info to the request
function auth(req, res, next) {
    // Get token from header
    const token = req.header('x-auth-token');

    // Check if no token
    if (!token) {
        return res.status(401).json({ msg: 'No token, authorization denied' });
    }

    // Verify token
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        
        // Attach user information (id, role, hostelId) to the request object
        req.user = decoded.user;
        next();
    } catch (e) {
        res.status(401).json({ msg: 'Token is not valid' });
    }
}

// Middleware to authorize specific roles
// Example usage: authorizeRole(['CHIEF_WARDEN', 'HOSTEL_WARDEN'])
function authorizeRole(allowedRoles) {
    return (req, res, next) => {
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({ msg: 'Access denied: Insufficient privileges' });
        }
        next();
    };
}

module.exports = { auth, authorizeRole };