// backend/seed.js
const { PrismaClient, UserRole, UrgencyLevel, ComplaintStatus } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { faker } = require('@faker-js/faker'); // Ensure faker is installed

const prisma = new PrismaClient();
const PASSWORD = 'password123';
const WARDEN_CONTACT_BASE = 9876000000;
const STUDENT_CONTACT_BASE = 8765000000;

const indianNames = [
    "Aarav Sharma", "Siya Patel", "Rohan Gupta", "Aditi Singh", "Kabir Yadav",
    "Priya Verma", "Aryan Joshi", "Anaya Reddy", "Vivaan Nair", "Ishani Kumar",
    "Dhruv Dixit", "Saanvi Rao", "Kian Shah", "Myra Dubey", "Rishaan Khan",
    "Aisha Ansari", "Reyansh Soni", "Zoya Malik", "Shourya Bhati", "Dia Choudhary"
];

const complaintDescriptions = [
    "Water leakage issue in the shared bathroom shower.",
    "The room light is flickering constantly and making a buzzing noise.",
    "Mess dinner tasted strange and several students reported stomach upset.",
    "WiFi signal drops out entirely in the evening, making online classes impossible.",
    "Main entrance door lock is jammed and difficult to open.",
    "Exposed wiring near the window posing a safety hazard.",
    "Drainage pipe in the sink is completely clogged.",
    "A medical emergency: high fever and severe headache.",
    "The common room TV has stopped working.",
    "Air conditioning unit in Room 305 is making loud grinding noises."
];

const user_roll_nos = Array.from({ length: 20 }, (_, i) => 22000 + i * 10 + faker.number.int({ min: 1, max: 9 }));
user_roll_nos.sort(() => 0.5 - Math.random()); // Shuffle for random assignment

async function main() {
    console.log('--- Starting Comprehensive Seeding ---');

    // --- 1. HASH PASSWORD ---
    const hashedPassword = await bcrypt.hash(PASSWORD, 10);

    // --- 2. CREATE STAFF TYPES (CATEGORIES) ---
    const categoriesData = [
        { name: 'Medical', defaultUrgency: UrgencyLevel.HIGH },
        { name: 'Electrical', defaultUrgency: UrgencyLevel.MEDIUM },
        { name: 'Plumbing', defaultUrgency: UrgencyLevel.MEDIUM },
        { name: 'WiFi/Network', defaultUrgency: UrgencyLevel.MEDIUM },
        { name: 'Food Mess', defaultUrgency: UrgencyLevel.LOW },
        { name: 'Structural', defaultUrgency: UrgencyLevel.MEDIUM },
        { name: 'Cleaning/Sanitation', defaultUrgency: UrgencyLevel.LOW },
    ];
    await prisma.staffType.createMany({ data: categoriesData, skipDuplicates: true });
    const categories = await prisma.staffType.findMany();
    console.log(`Created/Verified ${categories.length} Staff Categories.`);

    // --- 3. CREATE CHIEF WARDEN ---
    const chiefWarden = await prisma.user.upsert({
        where: { email: 'chiefwarden@rtu.ac.in' },
        update: {},
        create: {
            email: 'chiefwarden@rtu.ac.in',
            password: hashedPassword,
            name: 'Dr. Neha Chaturvedi',
            role: UserRole.CHIEF_WARDEN,
        },
    });
    console.log(`Created Chief Warden: ${chiefWarden.email}`);

    // --- 4. CREATE HOSTELS ---
    const hostelData = ["Hostel - 1", "Hostel - 2", "Hostel - 3", "Hostel - 4", "Hostel - 5"];
    await prisma.hostel.createMany({
        data: hostelData.map(name => ({ name, location: `${name} Block` })),
        skipDuplicates: true
    });
    const hostels = await prisma.hostel.findMany({ orderBy: { id: 'asc' } });
    console.log(`Created ${hostels.length} Hostels.`);

    // --- 5. CREATE HOSTEL WARDENS AND STAFF ---
    const wardens = [];
    for (let i = 0; i < hostels.length; i++) {
        const hostel = hostels[i];
        const wardenName = faker.person.fullName();
        const wardenEmail = `hostel${i + 1}warden@rtu.ac.in`;
        const contactDetails = (WARDEN_CONTACT_BASE + i).toString();

        const warden = await prisma.user.upsert({
            where: { email: wardenEmail },
            update: { managedHostel: { connect: { id: hostel.id } } },
            create: {
                email: wardenEmail,
                password: hashedPassword,
                name: wardenName,
                role: UserRole.HOSTEL_WARDEN,
                contactDetails,
                managedHostel: { connect: { id: hostel.id } },
            },
        });
        await prisma.hostel.update({
            where: { id: hostel.id },
            data: { wardenId: warden.id },
        });
        wardens.push(warden);
    }
    console.log(`Created ${wardens.length} Wardens.`);

    // Create 5 Staff members
    const staffTypesMap = {
        'Electrical': categories.find(c => c.name === 'Electrical').id,
        'Plumbing': categories.find(c => c.name === 'Plumbing').id,
        'Structural': categories.find(c => c.name === 'Structural').id,
        'Cleaning': categories.find(c => c.name === 'Cleaning/Sanitation').id,
        'Network': categories.find(c => c.name === 'WiFi/Network').id,
    };
    const staffMembers = [];
    const staffNames = ["Jitendra", "Shankar", "Vimal", "Ramesh", "Deepak"];
    const staffExpertise = ['Electrical', 'Plumbing', 'Structural', 'Cleaning', 'Network'];

    for (let i = 0; i < 5; i++) {
        const expertise = staffExpertise[i];
        const staffEmail = `${expertise.toLowerCase()}staff@rtu.ac.in`;
        const contactDetails = (STUDENT_CONTACT_BASE + 50 + i).toString();

        const staff = await prisma.user.upsert({
            where: { email: staffEmail },
            update: {},
            create: {
                email: staffEmail,
                password: hashedPassword,
                name: `${staffNames[i]} Staff`,
                role: UserRole.STAFF,
                contactDetails,
                assignedTypes: {
                    create: [{ typeId: staffTypesMap[expertise] }],
                },
            },
        });
        staffMembers.push(staff);
    }
    console.log(`Created 5 Staff Members.`);

    // --- 6. CREATE STUDENTS ---
    const students = [];
    for (let i = 0; i < 20; i++) {
        const rollNo = user_roll_nos[i].toString();
        const studentName = indianNames[i % indianNames.length];
        const studentEmail = `student${rollNo}@rtu.ac.in`;
        const contactDetails = (STUDENT_CONTACT_BASE + i).toString();
        const hostel = hostels[i % hostels.length]; // Cycle through 5 hostels
        const roomNo = `R${i + 1}0${i % 2}`; // Random room pattern

        const student = await prisma.user.upsert({
            where: { email: studentEmail },
            update: {},
            create: {
                email: studentEmail,
                password: hashedPassword,
                name: studentName,
                role: UserRole.STUDENT,
                rollNo,
                roomNo,
                contactDetails,
                assignedHostel: { connect: { id: hostel.id } },
            },
        });
        students.push(student);
    }
    console.log(`Created ${students.length} Students.`);

    // --- 7. CREATE COMPLAINTS (40 total) ---
    const complaintPromises = [];
    for (let i = 0; i < 40; i++) {
        const submitter = students[i % students.length];
        const categoryIndex = i % categories.length;
        const category = categories[categoryIndex];
        const description = complaintDescriptions[i % complaintDescriptions.length] + ` (Instance ${i + 1})`;
        
        // Randomly assign initial status for variety
        const statusPool = ['OPEN', 'ASSIGNED', 'WORK_IN_PROGRESS', 'AWAITING_STUDENT_APPROVAL'];
        let status = statusPool[faker.number.int({ min: 0, max: statusPool.length - 1 })];

        // Ensure status logic is followed
        let assignedToId = null;
        let closureFeedback = null;
        let rejectionReason = null;
        
        if (status !== 'OPEN') {
             // Assign a relevant staff member for non-open complaints
            const relevantStaff = staffMembers.find(s => 
                s.assignedTypes.some(at => at.typeId === category.id)
            ) || staffMembers[0]; // Default to first staff if no perfect match
            assignedToId = relevantStaff.id;
        }

        if (i % 8 === 0) status = 'REOPENED_BY_STUDENT';
        if (i % 10 === 0) {
            status = 'CLOSED_APPROVED_BY_STUDENT';
            closureFeedback = faker.number.int({ min: 3, max: 5 });
        }
        
        if (status === 'REOPENED_BY_STUDENT') {
            rejectionReason = "The initial fix did not address the root cause of the problem.";
        }

        complaintPromises.push(
            prisma.complaint.create({
                data: {
                    description,
                    categoryId: category.id,
                    submitterId: submitter.id,
                    hostelId: submitter.hostelId,
                    urgency: category.defaultUrgency,
                    status,
                    assignedToId,
                    closureFeedback,
                    rejectionReason,
                    createdAt: faker.date.recent({ days: 30 }), // Add varied dates
                    statusUpdatedOn: faker.date.recent({ days: 15 }),
                },
            })
        );
    }

    await Promise.all(complaintPromises);
    console.log(`Created 40 diverse Complaints.`);

}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
        console.log('--- Comprehensive Seeding Complete ---');
    });