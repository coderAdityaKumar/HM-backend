// backend/routes/complaints.js
const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const { auth, authorizeRole } = require('../middleware/auth');
const upload = require('../utils/upload');
const fs = require('fs');
const { sendMail } = require('../utils/email');

const prisma = new PrismaClient();

// @route   POST /api/complaints/submit
// @desc    Student submits a new complaint
// @access  Private (Student only)
router.post('/submit', [auth, authorizeRole(['STUDENT'])], (req, res) => {
    // Wrap Multer logic to handle the multipart form data
    upload(req, res, async (err) => {
        if (err) {
            // Multer error (e.g., file size limit)
            return res.status(400).json({ msg: err });
        }

        const { description, categoryId } = req.body;
        const submitterId = req.user.id;
        let visualEvidencePath = null;
        
        // If file was uploaded, store the path
        if (req.file) {
            visualEvidencePath = `/uploads/${req.file.filename}`;
        }

        if (!description || !categoryId) {
            // Clean up uploaded file if validation fails
            if (req.file) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({ msg: 'Please provide description and category.' });
        }

        try {
            // 1. Get the UrgencyLevel based on the selected categoryId
            const category = await prisma.staffType.findUnique({
                where: { id: parseInt(categoryId) },
                select: { defaultUrgency: true },
            });

            if (!category) {
                return res.status(404).json({ msg: 'Invalid category selected.' });
            }

            // 2. Create the Complaint
            const newComplaint = await prisma.complaint.create({
                data: {
                    description,
                    categoryId: parseInt(categoryId),
                    submitterId: submitterId,
                    visualEvidence: visualEvidencePath,
                    urgency: category.defaultUrgency, // Set based on category
                    // Hostel ID must be pulled from the Student's user record
                    hostelId: req.user.hostelId, 
                    status: 'OPEN',
                    statusUpdatedOn: new Date(),
                },
            });

            // 3. Optional: Send immediate notification to Hostel Warden about new complaint

            res.status(201).json({ msg: 'Complaint submitted successfully.', complaint: newComplaint });

        } catch (error) {
            console.error('Complaint submission error:', error);
            // Clean up uploaded file if database insertion fails
            if (req.file) {
                fs.unlinkSync(req.file.path);
            }
            res.status(500).send('Server Error');
        }
    });
});

// @route   PUT /api/complaints/:id/assign
// @desc    Hostel Warden assigns a complaint to a staff member
// @access  Private (Hostel Warden only)
router.put('/:id/assign', [auth, authorizeRole(['HOSTEL_WARDEN'])], async (req, res) => {
    const complaintId = parseInt(req.params.id);
    const { staffId } = req.body;
    const wardenHostelId = req.user.hostelId;

    if (!staffId) {
        return res.status(400).json({ msg: 'Staff ID is required for assignment.' });
    }

    try {
        // 1. Verify the complaint belongs to the Warden's hostel
        const complaint = await prisma.complaint.findUnique({
            where: { id: complaintId },
            select: { hostelId: true, status: true },
        });

        if (!complaint) {
            return res.status(404).json({ msg: 'Complaint not found.' });
        }
        if (complaint.hostelId !== wardenHostelId) {
             // Crucial data abstraction check
            return res.status(403).json({ msg: 'Access denied. Complaint does not belong to your hostel.' });
        }
        
        // 🚨 FIX: Allow assignment/reassignment for OPEN, ASSIGNED, and REOPENED statuses
        if (!['OPEN', 'ASSIGNED', 'REOPENED_BY_STUDENT', 'WORK_IN_PROGRESS'].includes(complaint.status)) {
            return res.status(400).json({ msg: `Complaint status is ${complaint.status}. Cannot assign/reassign.` });
        }

        // 2. Verify the target is actually a STAFF member
        const staff = await prisma.user.findUnique({
            where: { id: parseInt(staffId) },
            select: { role: true },
        });

        if (!staff || staff.role !== 'STAFF') {
            return res.status(400).json({ msg: 'Invalid staff member selected for assignment.' });
        }

        // 3. Update the complaint assignment and status
        const updatedComplaint = await prisma.complaint.update({
            where: { id: complaintId },
            data: {
                assignedToId: parseInt(staffId),
                status: 'ASSIGNED',
                statusUpdatedOn: new Date(),
            },
        });

        // 4. Optional: Send assignment email notification to Staff member

        res.json({ msg: 'Complaint assigned successfully.', complaint: updatedComplaint });

    } catch (error) {
        console.error('Assignment error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/complaints/student
// @desc    Student views their submitted complaints (with filters)
// @access  Private (Student only)
router.get('/student', [auth, authorizeRole(['STUDENT'])], async (req, res) => {
    const submitterId = req.user.id;
    const { status, categoryId, startDate, endDate } = req.query;

    const where = {
        submitterId: submitterId,
        // Optional filters
        ...(status && { status: status }),
        ...(categoryId && { categoryId: parseInt(categoryId) }),
        ...(startDate && endDate && {
            createdAt: {
                gte: new Date(startDate),
                lte: new Date(endDate),
            },
        }),
    };

    try {
        const complaints = await prisma.complaint.findMany({
            where: where,
            orderBy: { createdAt: 'desc' },
            // Include related data for the dashboard summary
            include: {
                category: { select: { name: true } },
                assignedTo: { select: { name: true, role: true } },
            },
        });

        res.json(complaints);
    } catch (error) {
        console.error('Student complaint retrieval error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/complaints/staff
// @desc    Staff views complaints assigned to them (prioritized queue)
// @access  Private (Staff only)
router.get('/staff', [auth, authorizeRole(['STAFF'])], async (req, res) => {
    const assignedToId = req.user.id;

    try {
        const complaints = await prisma.complaint.findMany({
            where: {
                assignedToId: assignedToId,
                // Staff only sees complaints that are open, assigned, or reopened
                status: {
                    in: ['ASSIGNED', 'WORK_IN_PROGRESS', 'REOPENED_BY_STUDENT'],
                },
            },
            // Prioritization: HIGH Urgency first, then by oldest creation date
            orderBy: [
                { urgency: 'desc' },
                { createdAt: 'asc' },
            ],
            include: {
                submittedBy: { select: { name: true, roomNo: true, assignedHostel: { select: { name: true } } } },
                category: { select: { name: true } },
            },
        });

        res.json(complaints);
    } catch (error) {
        console.error('Staff queue retrieval error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/complaints/warden/hostel
// @desc    Hostel Warden views all complaints for their assigned hostel(s)
//          Chief Warden can override with query param 'overrideHostelId'.
// @access  Private (Hostel Warden, Chief Warden)
router.get('/warden/hostel', [auth, authorizeRole(['HOSTEL_WARDEN', 'CHIEF_WARDEN'])], async (req, res) => {
    
    const { overrideHostelId, status, categoryId } = req.query;
    let targetHostelId;
    const isChiefWarden = req.user.role === 'CHIEF_WARDEN';

    if (isChiefWarden && overrideHostelId) {
        // Chief Warden is overriding the view
        targetHostelId = parseInt(overrideHostelId);
    } else {
        // Standard Warden (or Chief Warden without override) uses their own assigned ID
        targetHostelId = req.user.hostelId;
    }

    if (!targetHostelId) {
        return res.status(403).json({ msg: 'Access denied. User is not assigned to a hostel.' });
    }
    
    // Build the query filter
    const where = {
        hostelId: targetHostelId,
        // Optional filters
        ...(status && { status: status }),
        ...(categoryId && { categoryId: parseInt(categoryId) }),
    };

    try {
        const complaints = await prisma.complaint.findMany({
            where: where,
            orderBy: { createdAt: 'desc' },
            // Include related data for the dashboard summary
            include: {
                submittedBy: { select: { name: true, rollNo: true, roomNo: true } },
                category: { select: { name: true } },
                assignedTo: { select: { name: true, role: true } },
                hostel: { select: { name: true } }
            },
        });

        res.json(complaints);
    } catch (error) {
        console.error('Warden complaint oversight error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   GET /api/complaints/warden/stafflist
// @desc    Hostel Warden gets a list of all STAFF users for assignment purposes
// @access  Private (Hostel Warden only)
router.get('/warden/stafflist', [auth, authorizeRole(['HOSTEL_WARDEN', 'CHIEF_WARDEN'])], async (req, res) => {
    try {
        // Find all users who have the role STAFF
        const staffList = await prisma.user.findMany({
            where: {
                role: 'STAFF',
            },
            select: {
                id: true,
                name: true,
                email: true,
                contactDetails: true,
                // Include staff types to help the warden choose the right person
                assignedTypes: {
                    include: {
                        type: {
                            select: { name: true }
                        }
                    }
                }
            },
            orderBy: { name: 'asc' },
        });

        // Format the output to be cleaner for the frontend
        const formattedStaff = staffList.map(staff => ({
            id: staff.id,
            name: staff.name,
            email: staff.email,
            contactDetails: staff.contactDetails,
            types: staff.assignedTypes.map(at => at.type.name).join(', '),
        }));

        res.json(formattedStaff);
    } catch (error) {
        console.error('Warden staff list error:', error);
        res.status(500).send('Server Error');
    }
});

// @route   PUT /api/complaints/:id/resolve
// @desc    Staff marks complaint as resolved, submits proof, and sets status to AWAITING_STUDENT_APPROVAL
// @access  Private (Staff only)
router.put('/:id/resolve', [auth, authorizeRole(['STAFF'])], (req, res) => {
    
    // Use Multer for file upload (visual proof)
    upload(req, res, async (err) => {
        if (err) {
            return res.status(400).json({ msg: err });
        }

        const complaintId = parseInt(req.params.id);
        const assignedToId = req.user.id;
        let resolutionProofPath = null;
        
        // Ensure proof is provided
        if (!req.file) {
            return res.status(400).json({ msg: 'Visual proof of resolution is required.' });
        }
        
        resolutionProofPath = `/uploads/${req.file.filename}`;

        try {
            // Verify the complaint is assigned to THIS staff member
            const complaint = await prisma.complaint.findUnique({
                where: { id: complaintId },
                select: { assignedToId: true, status: true },
            });

            if (!complaint || complaint.assignedToId !== assignedToId) {
                return res.status(403).json({ msg: 'Access denied. You are not assigned to this complaint.' });
            }
            if (!['ASSIGNED', 'WORK_IN_PROGRESS', 'REOPENED_BY_STUDENT'].includes(complaint.status)) {
                return res.status(400).json({ msg: `Complaint status is ${complaint.status}. Cannot mark as resolved.` });
            }

            // Update status and store proof path
            const updatedComplaint = await prisma.complaint.update({
                where: { id: complaintId },
                data: {
                    status: 'AWAITING_STUDENT_APPROVAL',
                    visualEvidence: resolutionProofPath, // Overwriting student's evidence with resolution proof
                    statusUpdatedOn: new Date(), // Critical: Starts the 3-day timer
                },
            });

            // Optional: Send email to student about pending approval

            res.json({ msg: 'Resolution submitted, awaiting student approval.', complaint: updatedComplaint });

        } catch (error) {
            console.error('Resolution submission error:', error);
            // Clean up uploaded file if database insertion fails
            if (req.file) {
                fs.unlinkSync(req.file.path);
            }
            res.status(500).send('Server Error');
        }
    });
});

// @route   PUT /api/complaints/:id/closure
// @desc    Student approves, rejects, and provides feedback on resolution
// @access  Private (Student only)
router.put('/:id/closure', [auth, authorizeRole(['STUDENT'])], async (req, res) => {
    const complaintId = parseInt(req.params.id);
    const { isSatisfied, rejectionReason, closureFeedback } = req.body;
    const submitterId = req.user.id;

    if (isSatisfied === undefined) {
        return res.status(400).json({ msg: 'Satisfaction status is required.' });
    }

    try {
        const complaint = await prisma.complaint.findUnique({
            where: { id: complaintId },
            include: { 
                submittedBy: { select: { id: true, email: true } },
                hostel: { 
                    select: { 
                        warden: { select: { email: true, name: true } } 
                    } 
                },
                assignedTo: { select: { name: true } },
                category: { select: { name: true } }
            },
        });

        if (!complaint || complaint.submittedBy.id !== submitterId) {
            return res.status(403).json({ msg: 'Access denied. You did not submit this complaint.' });
        }
        if (complaint.status !== 'AWAITING_STUDENT_APPROVAL') {
            return res.status(400).json({ msg: 'Complaint is not awaiting your approval.' });
        }

        let newStatus;
        let updateData = { rejectionReason: null, closureFeedback: null };
        let emailSubject = '';
        let emailBody = '';
        const wardenEmail = complaint.hostel?.warden?.email;

        if (isSatisfied) {
            // A) Approval
            newStatus = 'CLOSED_APPROVED_BY_STUDENT';
            updateData.closureFeedback = parseInt(closureFeedback) || 0; // Capture rating
            emailSubject = `Complaint #${complaintId} CLOSED: Approved by Student`;
            emailBody = `The complaint "${complaint.description.substring(0, 50)}..." has been **APPROVED** by the student, ${complaint.submittedBy.name}. The complaint is now closed.`;
        } else {
            // B) Rejection (Re-open)
            if (!rejectionReason) {
                return res.status(400).json({ msg: 'Rejection reason is mandatory.' });
            }
            newStatus = 'REOPENED_BY_STUDENT';
            updateData.rejectionReason = rejectionReason;
            
            // Mandatory Email to Hostel Warden
            emailSubject = `🚨 Complaint RE-OPENED: #${complaintId} (${complaint.category.name})`;
            emailBody = `
                <p>The following complaint has been **RE-OPENED** by the student:</p>
                <ul>
                    <li>**Complaint ID:** #${complaintId}</li>
                    <li>**Hostel:** ${complaint.hostel.name}</li>
                    <li>**Student:** ${complaint.submittedBy.name}</li>
                    <li>**Staff Assigned:** ${complaint.assignedTo?.name || 'N/A'}</li>
                </ul>
                <p><strong>Student's Reason for Rejection:</strong> ${rejectionReason}</p>
                <p>The complaint has been returned to the assigned staff member's queue.</p>
            `;
            
            if (wardenEmail) {
                await sendMail({
                    to: wardenEmail,
                    subject: emailSubject,
                    html: emailBody
                });
            }
        }
        
        const updatedComplaint = await prisma.complaint.update({
            where: { id: complaintId },
            data: { 
                status: newStatus, 
                statusUpdatedOn: new Date(),
                ...updateData
            },
        });

        res.json({ msg: `Complaint ${newStatus === 'REOPENED_BY_STUDENT' ? 'rejected and re-opened.' : 'closed.'}`, complaint: updatedComplaint });

    } catch (error) {
        console.error('Closure error:', error);
        res.status(500).send('Server Error');
    }
});

module.exports = router;