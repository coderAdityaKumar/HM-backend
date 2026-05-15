const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const { auth } = require('../middleware/auth'); // Only need auth, not authorizeRole

const prisma = new PrismaClient();

// @route   GET /api/data/categories
// @desc    Get all complaint categories (StaffType) for forms
// @access  Private (All authenticated users)
router.get('/categories', auth, async (req, res) => {
    try {
        const categories = await prisma.staffType.findMany({
            select: { id: true, name: true, defaultUrgency: true },
            orderBy: { name: 'asc' }
        });
        res.json(categories);
    } catch (error) {
        console.error('Category fetch error:', error);
        res.status(500).send('Server Error');
    }
});

module.exports = router;