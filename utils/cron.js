// backend/utils/cron.js
const cron = require('node-cron');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
// Define the threshold: 3 days in milliseconds (3 * 24 * 60 * 60 * 1000)
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

async function autoCloseComplaints() {
    console.log('--- CRON JOB: Running auto-closure check ---');
    
    // Calculate the cutoff date: 3 days ago
    const cutoffDate = new Date(Date.now() - THREE_DAYS_MS);

    try {
        // Find complaints that meet the criteria:
        // 1. Status is 'AWAITING_STUDENT_APPROVAL'
        // 2. statusUpdatedOn date is older than the cutoffDate (3 days ago)
        const pendingComplaints = await prisma.complaint.findMany({
            where: {
                status: 'AWAITING_STUDENT_APPROVAL',
                statusUpdatedOn: {
                    lte: cutoffDate, // Less than or equal to the cutoff date
                },
            },
            select: { id: true, submitterId: true },
        });

        if (pendingComplaints.length === 0) {
            console.log('No complaints found for auto-closure.');
            return;
        }

        const complaintIdsToClose = pendingComplaints.map(c => c.id);

        // Batch Update: Change status of all found complaints
        const result = await prisma.complaint.updateMany({
            where: {
                id: { in: complaintIdsToClose },
            },
            data: {
                status: 'CLOSED_AUTO_APPROVED',
                statusUpdatedOn: new Date(),
            },
        });

        console.log(`Auto-closed ${result.count} complaint(s) due to student inaction.`);
        
    } catch (error) {
        console.error('CRON JOB ERROR during auto-closure:', error);
    }
}

function startCronJobs() {
    // Schedule the job to run once a day at 2:00 AM (server time)
    // You can adjust this schedule as needed (e.g., '* * * * *' for every minute during testing)
    cron.schedule('0 2 * * *', () => {
        autoCloseComplaints();
    });

    // Run once immediately on startup for testing/initial check
    autoCloseComplaints();
    
    console.log('--- Cron job scheduler started ---');
}

module.exports = { startCronJobs };