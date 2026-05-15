// backend/routes/authRoutes.js
const express = require('express');
const router = express.Router();
const { PrismaClient, UserRole } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET;

// @route   POST /api/auth/login
// @desc    Authenticate user & get token
// @access  Public
router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    try {
        // 🚨 FIX: Explicitly select necessary fields, especially for the Warden's hostel linkage 🚨
        const user = await prisma.user.findUnique({ 
            where: { email },
            select: {
                id: true,
                password: true,
                role: true,
                hostelId: true, // This is for Student/Staff linkage
                // CRITICAL FOR WARDEN: Check the managedHostel relation link
                managedHostel: { select: { id: true } }
            }
        });

        if (!user) {
            return res.status(400).json({ msg: 'Invalid Credentials' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ msg: 'Invalid Credentials' });
        }

        // Determine the authoritative hostel ID for the session
        let userHostelId = user.hostelId; // Start with the student/staff link

        if (user.role === UserRole.HOSTEL_WARDEN) {
            // If the user is a Warden, prioritize the ID from the managedHostel relation, 
            // as this is the most reliable link for their role.
            userHostelId = user.managedHostel?.id || user.hostelId;
        }

        const payload = {
            user: {
                id: user.id,
                role: user.role,
                hostelId: userHostelId // <--- Uses the robustly fetched ID
            }
        };

        jwt.sign(
            payload,
            JWT_SECRET,
            { expiresIn: '5h' },
            (err, token) => {
                if (err) throw err;
                res.json({ token, role: user.role });
            }
        );
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
});

module.exports = router;