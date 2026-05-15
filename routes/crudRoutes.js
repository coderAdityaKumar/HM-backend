// backend/routes/crudRoutes.js
const express = require('express');
const router = express.Router();
const { PrismaClient, UserRole } = require('@prisma/client');
const { auth, authorizeRole } = require('../middleware/auth');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

// Apply auth and CHIEF_WARDEN role check to all routes in this file
router.use(auth, authorizeRole(['CHIEF_WARDEN']));

// --- CRUD for HOSTELS ---

// @route   GET /api/crud/hostels
// @desc    Get all Hostels
// @access  Private (Chief Warden)
router.get('/hostels', async (req, res) => {
    try {
        const hostels = await prisma.hostel.findMany({
            include: { warden: { select: { id: true, name: true } } },
        });
        res.json(hostels);
    } catch (error) {
        res.status(500).send('Server Error');
    }
});

// @route   POST /api/crud/hostels
// @desc    Create new Hostel
// @access  Private (Chief Warden)
router.post('/hostels', async (req, res) => {
    const { name, location, wardenId } = req.body;
    try {
        const newHostel = await prisma.hostel.create({
            data: { 
                name, 
                location,
                wardenId: wardenId ? parseInt(wardenId) : null,
            },
        });
        // If wardenId is provided, ensure the User's managedHostel is linked (handled by Prisma on create/update)
        res.status(201).json(newHostel);
    } catch (error) {
        console.error(error);
        res.status(400).json({ msg: 'Hostel creation failed. Name may already exist.' });
    }
});


// --- CRUD for WARDENS & STAFF ---

// @route   POST /api/crud/users/warden-staff
// @desc    Create new Hostel Warden or Staff user
// @access  Private (Chief Warden)
router.post('/users/warden-staff', async (req, res) => {
    const { email, password, name, role, contactDetails, hostelId, staffTypeIds, rollNo, roomNo } = req.body;
    
    if (!email || !password || !name || !role) {
        return res.status(400).json({ msg: 'Missing required user fields.' });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        
        // 1. Start building the base data object
        const data = {
            email,
            password: hashedPassword,
            name,
            role,
            contactDetails, // This covers all roles where contactDetails is provided
        };

        // 2. Add role-specific fields to the data object
        if (role === UserRole.STUDENT) {
            // CRITICAL FIX: Explicitly assign Student fields here
            if (!rollNo || !roomNo || !hostelId) {
                return res.status(400).json({ msg: 'Student must have Roll No., Room No., and Assigned Hostel.' });
            }
            data.rollNo = rollNo;
            data.roomNo = roomNo;
            data.hostelId = parseInt(hostelId); // Link to assigned hostel
        } 
        
        if (role === UserRole.HOSTEL_WARDEN && hostelId) {
            data.hostelId = parseInt(hostelId);
        }

        if (role === UserRole.STAFF && staffTypeIds && staffTypeIds.length) {
            data.assignedTypes = {
                create: staffTypeIds.map(typeId => ({ typeId: parseInt(typeId) }))
            };
        }

        // 3. Create the user
        const newUser = await prisma.user.create({ data });

        // 4. Update the Hostel record if a new Warden was created
        if (newUser.role === UserRole.HOSTEL_WARDEN && hostelId) {
             await prisma.hostel.update({
                where: { id: parseInt(hostelId) },
                data: { wardenId: newUser.id },
            });
        }

        res.status(201).json({ msg: `User (${role}) created successfully.`, user: newUser });
    } catch (error) {
        console.error(error);
        // Check for specific Prisma errors (e.g., unique constraint violation)
        if (error.code === 'P2002') {
             return res.status(400).json({ msg: 'User creation failed: Email, Roll No, or Hostel ID already in use.' });
        }
        res.status(500).json({ msg: 'User creation failed due to server error.' });
    }
});

// --- CRUD for CATEGORIES (StaffType) ---

// @route   POST /api/crud/categories
// @desc    Create new Complaint Category (StaffType)
// @access  Private (Chief Warden)
router.post('/categories', async (req, res) => {
    const { name, defaultUrgency } = req.body;
    try {
        const newCategory = await prisma.staffType.create({
            data: { name, defaultUrgency }
        });
        res.status(201).json(newCategory);
    } catch (error) {
        res.status(400).json({ msg: 'Category creation failed. Name may already exist.' });
    }
});

// @route   PUT /api/crud/hostels/:id
// @desc    Update Hostel (primarily Warden assignment)
// @access  Private (Chief Warden)
router.put('/hostels/:id', async (req, res) => {
    const hostelId = parseInt(req.params.id);
    const { name, location, wardenId } = req.body;
    
    // Data object for update
    const updateData = {
        ...(name && { name }),
        ...(location && { location }),
        // wardenId can be null if 'Unassign Warden' is selected
        wardenId: wardenId !== undefined ? (wardenId === null ? null : parseInt(wardenId)) : undefined,
    };
    
    try {
        const updatedHostel = await prisma.hostel.update({
            where: { id: hostelId },
            data: updateData,
            include: { warden: { select: { id: true, name: true } } },
        });

        res.json(updatedHostel);
    } catch (error) {
        console.error(error);
        res.status(400).json({ msg: 'Hostel update failed.' });
    }
});

// @route   PUT /api/crud/categories/:id
// @desc    Update existing Complaint Category (StaffType) name or defaultUrgency
// @access  Private (Chief Warden)
router.put('/categories/:id', async (req, res) => {
    const categoryId = parseInt(req.params.id);
    const { name, defaultUrgency } = req.body;

    if (!name && !defaultUrgency) {
        return res.status(400).json({ msg: 'Must provide a name or defaultUrgency to update.' });
    }

    // Build the data object for the update, ensuring only provided fields are included
    const updateData = {};
    if (name) updateData.name = name;
    if (defaultUrgency) updateData.defaultUrgency = defaultUrgency;

    try {
        const updatedCategory = await prisma.staffType.update({
            where: { id: categoryId },
            data: updateData
        });
        res.json(updatedCategory);
    } catch (error) {
        console.error("Category update error:", error);
        res.status(400).json({ msg: 'Category update failed. Name may already exist.' });
    }
});

// @route   PUT /api/crud/users/:id
// @desc    Chief Warden updates any user's name, email, role, or associated IDs.
// @access  Private (Chief Warden)
router.put('/users/:id', async (req, res) => {
    const userId = parseInt(req.params.id);
    const { name, email, role, rollNo, roomNo, contactDetails, hostelId, staffTypeIds } = req.body;
    
    // Prepare data object, only including fields that were explicitly sent
    const updateData = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email;
    if (role) updateData.role = role;
    if (contactDetails !== undefined) updateData.contactDetails = contactDetails;

    try {
        // Handle role-specific fields and clear old relations if necessary

        if (role === UserRole.STUDENT) {
            if (rollNo !== undefined) updateData.rollNo = rollNo;
            if (roomNo !== undefined) updateData.roomNo = roomNo;
            if (hostelId !== undefined) updateData.hostelId = parseInt(hostelId) || null;
            
        } else if (role === UserRole.HOSTEL_WARDEN) {
             if (hostelId !== undefined) {
                 updateData.hostelId = parseInt(hostelId) || null;
                 // NOTE: You would need complex logic here to update the Hostel's wardenId field too.
             }
        } else if (role === UserRole.STAFF && staffTypeIds !== undefined) {
            // CRITICAL: First delete all existing relations, then create new ones.
            await prisma.staffTypeOnUser.deleteMany({
                where: { staffId: userId }
            });
            updateData.assignedTypes = {
                create: staffTypeIds.map(typeId => ({ typeId: parseInt(typeId) }))
            };
        }
        
        const updatedUser = await prisma.user.update({
            where: { id: userId },
            data: updateData
        });

        res.json(updatedUser);
    } catch (error) {
        console.error("User update error:", error);
        res.status(400).json({ msg: 'User update failed. Check email/roll number uniqueness.' });
    }
});


// @route   DELETE /api/crud/users/:id
// @desc    Chief Warden deletes a user.
// @access  Private (Chief Warden)
router.delete('/users/:id', async (req, res) => {
    const userId = parseInt(req.params.id);

    try {
        // Clean up relations first (especially StaffTypeOnUser)
        await prisma.staffTypeOnUser.deleteMany({
            where: { staffId: userId }
        });
        
        // Delete the user
        await prisma.user.delete({
            where: { id: userId }
        });

        // NOTE: Additional logic needed if the deleted user was a Hostel Warden (to clear Hostel.wardenId)
        
        res.status(204).send(); // 204 No Content for successful deletion
    } catch (error) {
        console.error("User deletion error:", error);
        res.status(400).json({ msg: 'User deletion failed. Check if user still linked to data.' });
    }
});

module.exports = router;