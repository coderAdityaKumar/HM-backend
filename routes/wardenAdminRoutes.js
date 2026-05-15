// backend/routes/wardenAdminRoutes.js
const express = require('express');
const router = express.Router();
const { PrismaClient, UserRole } = require('@prisma/client');
const { auth, authorizeRole } = require('../middleware/auth');

const prisma = new PrismaClient();

// Apply authorization middleware to all routes in this file
router.use(auth, authorizeRole(['HOSTEL_WARDEN']));

// @route   PUT /api/warden/students/:id/room
// @desc    Hostel Warden updates a student's Room No.
// @access  Private (Hostel Warden only)
router.put('/students/:id/room', async (req, res) => {
    const studentId = parseInt(req.params.id);
    const { newRoomNo } = req.body;
    const wardenHostelId = req.user.hostelId;

    if (!newRoomNo) {
        return res.status(400).json({ msg: 'New room number is required.' });
    }
    if (!wardenHostelId) {
        return res.status(403).json({ msg: 'Warden is not assigned to a hostel to perform this action.' });
    }

    try {
        // 1. Verify the user is a Student AND belongs to the Warden's hostel
        const student = await prisma.user.findUnique({
            where: { id: studentId },
            select: { role: true, hostelId: true },
        });

        if (!student || student.role !== UserRole.STUDENT) {
            return res.status(404).json({ msg: 'User not found or is not a student.' });
        }
        if (student.hostelId !== wardenHostelId) {
            // Crucial data abstraction check
            return res.status(403).json({ msg: 'Access denied. Student does not belong to your assigned hostel.' });
        }

        // 2. Update the student's room number
        const updatedStudent = await prisma.user.update({
            where: { id: studentId },
            data: { roomNo: newRoomNo },
            select: { id: true, name: true, rollNo: true, roomNo: true }
        });

        res.json({ msg: 'Student room number updated successfully.', student: updatedStudent });

    } catch (error) {
        console.error('Warden student update error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/warden/students
// @desc    Get all Students belonging to the Warden's hostel
// @access  Private (Hostel Warden)
router.get('/students', async (req, res) => {
    const wardenHostelId = req.user.hostelId;

    try {
        const students = await prisma.user.findMany({
            where: {
                role: 'STUDENT',
                hostelId: wardenHostelId,
            },
            select: {
                id: true,
                name: true,
                email: true,
                rollNo: true,
                roomNo: true,
                assignedHostel: { select: { name: true } }
            },
            orderBy: { name: 'asc' }
        });
        res.json(students);
    } catch (error) {
        console.error('Warden student fetch error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/warden/staff
// @desc    Get all Staff users globally (for CRUD operations)
// @access  Private (Hostel Warden)
router.get('/staff', async (req, res) => {
    try {
        const staffList = await prisma.user.findMany({
            where: {
                role: 'STAFF',
            },
            select: {
                id: true,
                name: true,
                email: true,
                contactDetails: true,
                assignedTypes: {
                    select: { type: { select: { name: true } } }
                }
            },
            orderBy: { name: 'asc' }
        });

        res.json(staffList);
    } catch (error) {
        console.error('Warden staff fetch error:', error);
        res.status(500).send('Server Error');
    }
});

module.exports = router;