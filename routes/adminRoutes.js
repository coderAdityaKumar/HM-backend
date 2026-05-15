// backend/routes/adminRoutes.js
const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const { auth, authorizeRole } = require('../middleware/auth');

const prisma = new PrismaClient();

// Chief Warden Authorization Middleware (applied to all routes in this file)
router.use(auth, authorizeRole(['CHIEF_WARDEN']));

// @route   GET /api/admin/complaints/all
// @desc    Chief Warden views ALL complaints across ALL hostels
// @access  Private (Chief Warden only)
router.get('/complaints/all', async (req, res) => {
    // Filters based on the Chief Warden's requirements
    const { status, categoryId, hostelId } = req.query;

    const where = {
        // Optional filters
        ...(status && { status: status }),
        ...(categoryId && { categoryId: parseInt(categoryId) }),
        ...(hostelId && { hostelId: parseInt(hostelId) }),
    };

    try {
        const complaints = await prisma.complaint.findMany({
            where: where,
            orderBy: { createdAt: 'desc' },
            include: {
                submittedBy: { select: { name: true, rollNo: true } },
                hostel: { select: { name: true } },
                category: { select: { name: true } },
                assignedTo: { select: { name: true } },
            },
        });

        res.json(complaints);
    } catch (error) {
        console.error('Chief Warden complaint retrieval error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/admin/staff/performance
// @desc    Chief Warden views Staff performance metrics (ART, Ratings)
// @access  Private (Chief Warden only)
router.get('/staff/performance', async (req, res) => {
    try {
        // 1. Get all staff users
        const staffUsers = await prisma.user.findMany({
            where: { role: 'STAFF' },
            select: { id: true, name: true, assignedTypes: { include: { type: { select: { name: true } } } } },
        });

        const staffPerformance = await Promise.all(staffUsers.map(async (staff) => {
            // 2. Find all complaints closed by this staff member (approved or auto-approved)
            const closedComplaints = await prisma.complaint.findMany({
                where: {
                    assignedToId: staff.id,
                    status: {
                        in: ['CLOSED_APPROVED_BY_STUDENT', 'CLOSED_AUTO_APPROVED'],
                    },
                },
                select: {
                    id: true,
                    createdAt: true,
                    updatedAt: true, // This represents final closure time
                    closureFeedback: true, // Student rating (1-5)
                    status: true,
                },
            });

            // Calculate Metrics
            const resolvedCount = closedComplaints.length;
            const approvedByStudentCount = closedComplaints.filter(c => c.status === 'CLOSED_APPROVED_BY_STUDENT').length;

            let totalResolutionTimeMs = 0;
            let totalRating = 0;
            let ratedCount = 0;

            closedComplaints.forEach(c => {
                // Resolution time (Time from creation to closure)
                totalResolutionTimeMs += c.updatedAt.getTime() - c.createdAt.getTime();
                
                // Rating aggregation (only for complaints approved by student)
                if (c.status === 'CLOSED_APPROVED_BY_STUDENT' && c.closureFeedback !== null) {
                    totalRating += c.closureFeedback;
                    ratedCount++;
                }
            });

            const avgResolutionTimeHours = resolvedCount > 0 ? (totalResolutionTimeMs / resolvedCount) / (1000 * 60 * 60) : 0;
            const avgStudentRating = ratedCount > 0 ? totalRating / ratedCount : 0;

            return {
                id: staff.id,
                name: staff.name,
                expertise: staff.assignedTypes.map(at => at.type.name),
                resolvedCount: resolvedCount,
                approvedByStudentCount: approvedByStudentCount,
                avgResolutionTime: parseFloat(avgResolutionTimeHours.toFixed(2)), // in hours
                avgStudentRating: parseFloat(avgStudentRating.toFixed(2)), // 1-5 scale
            };
        }));

        res.json(staffPerformance);

    } catch (error) {
        console.error('Staff performance error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/admin/metrics/global
// @desc    Chief Warden views global system metrics (volume, status breakdown)
// @access  Private (Chief Warden only)
router.get('/metrics/global', async (req, res) => {
    try {
        // 1. Complaint Volume by Status
        const statusBreakdown = await prisma.complaint.groupBy({
            by: ['status'],
            _count: { id: true },
        });

        // 2. Complaint Volume by Category
        const categoryBreakdown = await prisma.complaint.groupBy({
            by: ['categoryId'],
            _count: { id: true },
            orderBy: { _count: { id: 'desc' } }
        });

        // 3. Fetch Category names to map the IDs
        const categories = await prisma.staffType.findMany({
            select: { id: true, name: true }
        });
        const categoryMap = categories.reduce((map, cat) => {
            map[cat.id] = cat.name;
            return map;
        }, {});

        // 4. Complaint Volume by Hostel
        const hostelBreakdown = await prisma.complaint.groupBy({
            by: ['hostelId'],
            _count: { id: true },
            orderBy: { _count: { id: 'desc' } }
        });
        
        // 5. Fetch Hostel names to map the IDs
        const hostels = await prisma.hostel.findMany({
            select: { id: true, name: true }
        });
        const hostelMap = hostels.reduce((map, host) => {
            map[host.id] = host.name;
            return map;
        }, {});

        res.json({
            totalComplaints: await prisma.complaint.count(),
            statusBreakdown: statusBreakdown.map(item => ({
                status: item.status,
                count: item._count.id
            })),
            categoryBreakdown: categoryBreakdown.map(item => ({
                category: categoryMap[item.categoryId] || 'Unknown',
                count: item._count.id
            })),
            hostelBreakdown: hostelBreakdown.map(item => ({
                hostel: hostelMap[item.hostelId] || 'Unassigned',
                count: item._count.id
            })),
        });

    } catch (error) {
        console.error('Global metrics error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/admin/categories
// @desc    Get all complaint categories (StaffType) for forms
// @access  Private (All authenticated users need this)
router.get('/categories', auth, async (req, res) => { // NOTE: Only auth middleware, not authorizeRole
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

// @route   GET /api/admin/users
// @desc    Chief Warden gets users filtered by role (e.g., HOSTEL_WARDEN)
// @access  Private (Chief Warden only)
router.get('/users', async (req, res) => {
    const { role } = req.query;

    if (!role) {
        return res.status(400).json({ msg: 'Role parameter is required.' });
    }

    try {
        const users = await prisma.user.findMany({
            where: {
                role: role
            },
            select: {
                id: true,
                name: true,
                email: true,
                rollNo: true,
                hostelId: true,
                contactDetails: true,
            },
            orderBy: { name: 'asc' }
        });

        res.json(users);
    } catch (error) {
        console.error('User fetch error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/admin/hostels/summary
// @desc    Chief Warden gets summarized data for all hostels (complaint counts, warden)
// @access  Private (Chief Warden only)
router.get('/hostels/summary', async (req, res) => {
    try {
        // 1. Get all hostels with assigned warden
        const hostels = await prisma.hostel.findMany({
            include: {
                warden: { select: { name: true } }
            }
        });

        // 2. Get complaint counts grouped by hostel and status
        const complaintCounts = await prisma.complaint.groupBy({
            by: ['hostelId', 'status'],
            _count: {
                id: true,
            },
        });

        // 3. Map counts back to hostels
        const summary = hostels.map(hostel => {
            const counts = complaintCounts.filter(c => c.hostelId === hostel.id);

            const total = counts.reduce((sum, c) => sum + c._count.id, 0);
            const open = counts.find(c => c.status === 'OPEN')?._count.id || 0;
            const assigned = counts.find(c => c.status === 'ASSIGNED')?._count.id || 0;
            const reopened = counts.find(c => c.status === 'REOPENED_BY_STUDENT')?._count.id || 0;
            const awaitingApproval = counts.find(c => c.status === 'AWAITING_STUDENT_APPROVAL')?._count.id || 0;
            
            const resolved = counts.find(c => c.status === 'CLOSED_APPROVED_BY_STUDENT')?._count.id || 0;
            const autoApproved = counts.find(c => c.status === 'CLOSED_AUTO_APPROVED')?._count.id || 0;
            const closedTotal = resolved + autoApproved;
            
            const activeTotal = open + assigned + reopened + awaitingApproval + 
                               (counts.find(c => c.status === 'WORK_IN_PROGRESS')?._count.id || 0);

            return {
                id: hostel.id,
                name: hostel.name,
                location: hostel.location,
                wardenName: hostel.warden?.name || 'Unassigned',
                counts: {
                    total,
                    activeTotal,
                    open,
                    reopened,
                    awaitingApproval,
                    closedTotal,
                }
            };
        });

        res.json(summary);
    } catch (error) {
        console.error("Hostel Summary Error:", error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/admin/users/all
// @desc    Chief Warden gets all users with search and filter capabilities
// @access  Private (Chief Warden only)
router.get('/users/all', async (req, res) => {
    const { role, search } = req.query;

    let where = {};

    if (role && role !== 'ALL') {
        where.role = role;
    }

    if (search) {
        // Search across multiple fields (name, email, rollNo) using OR condition
        where.OR = [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { rollNo: { contains: search, mode: 'insensitive' } },
        ];
    }

    try {
        const users = await prisma.user.findMany({
            where: where,
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                rollNo: true,
                roomNo: true,
                contactDetails: true,
                assignedHostel: { select: { name: true } },
                // Include assigned staff types for Staff members
                assignedTypes: {
                    select: { type: { select: { name: true } } }
                }
            },
            orderBy: { name: 'asc' }
        });

        res.json(users);
    } catch (error) {
        console.error('All users fetch error:', error);
        res.status(500).send('Server Error');
    }
});

module.exports = router;